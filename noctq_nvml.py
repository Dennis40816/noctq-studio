"""Read GPU counters from the NVIDIA driver directly.

Starting nvidia-smi once per second costs a process launch each time. NVML is the
library behind that tool, ships with the driver, and answers in microseconds.
"""
import ctypes
import os
import threading
from pathlib import Path

_lock = threading.Lock()
_state = None


class _Memory(ctypes.Structure):
    # Version 2 keeps driver-reserved memory apart, so 'used' matches nvidia-smi.
    _fields_ = [('version', ctypes.c_uint), ('total', ctypes.c_ulonglong), ('reserved', ctypes.c_ulonglong),
                ('free', ctypes.c_ulonglong), ('used', ctypes.c_ulonglong)]


class _Utilization(ctypes.Structure):
    _fields_ = [('gpu', ctypes.c_uint), ('memory', ctypes.c_uint)]


def _open():
    """Return (library, device) once, or False when this machine has no usable driver."""
    global _state
    with _lock:
        if _state is None:
            _state = False
            try:
                library = ctypes.CDLL(str(Path(os.environ['SystemRoot']) / 'System32' / 'nvml.dll'))
                device = ctypes.c_void_p()
                if library.nvmlInit_v2() == 0 and library.nvmlDeviceGetHandleByIndex_v2(0, ctypes.byref(device)) == 0:
                    _state = library, device
            except (OSError, KeyError, AttributeError):
                pass
        return _state


def _memory(library, device):
    memory = _Memory(version=ctypes.sizeof(_Memory) | 2 << 24)
    try:
        return memory if library.nvmlDeviceGetMemoryInfo_v2(device, ctypes.byref(memory)) == 0 else None
    except AttributeError:
        return None


def used_mib():
    """Memory in use on the first GPU, or None."""
    opened = _open()
    if not opened:
        return None
    memory = _memory(*opened)
    return memory.used >> 20 if memory else None


def sample():
    """Same fields as the nvidia-smi query in noctq_live_status, or None."""
    opened = _open()
    if not opened:
        return None
    library, device = opened
    memory = _memory(library, device)
    load, heat, name = _Utilization(), ctypes.c_uint(), ctypes.create_string_buffer(96)
    if not memory:
        return None
    value = {'name': None, 'util': None, 'used_mib': memory.used >> 20, 'total_mib': memory.total >> 20, 'temp_c': None}
    if library.nvmlDeviceGetName(device, name, 96) == 0:
        value['name'] = name.value.decode('utf-8', 'replace')
    if library.nvmlDeviceGetUtilizationRates(device, ctypes.byref(load)) == 0:
        value['util'] = load.gpu
    if library.nvmlDeviceGetTemperature(device, 0, ctypes.byref(heat)) == 0:
        value['temp_c'] = heat.value
    return value

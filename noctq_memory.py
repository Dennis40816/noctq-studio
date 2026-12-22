"""How much memory this computer still has for programs.

ComfyUI works out the reference pictures of an edit once and keeps the result in main memory for every step, but only
when free RAM holds the result and 3 GB more. As int8 that is about 7 GB for a 1920 x 1088 edit and 12 GB for 2752 x 1536.
With less, it works them out again in every step. The picture is the same, the edit takes about half as long again, and
ComfyUI does not say so.

Windows also limits what it promises to programs, RAM and page file together. When that runs out, programs fail to
start or stop. So the smaller of the two is what is really left.
"""
import ctypes
import sys

LOW_MIB = 3072


class _Status(ctypes.Structure):
    _fields_ = [('length', ctypes.c_ulong), ('load', ctypes.c_ulong),
                *((name, ctypes.c_ulonglong) for name in ('ram', 'ram_free', 'limit', 'limit_free', 'virtual', 'virtual_free', 'extended'))]


def sample():
    """{'free_mib', 'total_mib', 'low'}, or None where Windows is not there to ask."""
    if sys.platform != 'win32':
        return None
    status = _Status(length=ctypes.sizeof(_Status))
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        return None
    free = min(status.ram_free, status.limit_free) >> 20
    return {'free_mib': free, 'total_mib': status.ram >> 20, 'low': free < LOW_MIB}

"""Where a backup could go: cloud drives that this computer shows as a folder, and other disks. And where a person looks for a file. Nothing here signs in anywhere."""
import ctypes
import json
import os
import re
import uuid
from pathlib import Path

FOLDER = 'NoctQ 備份'
CLOUD = ('My Drive', '我的雲端硬碟')  # What Google Drive calls the folder of the person.
FIXED, REMOVABLE, NETWORK = 3, 2, 4
STAND_IN = 'NOCTQ_DRIVES'  # Only for tests, so that they never ask the disks of this computer: [[root, label]] as JSON, or '' for none.
DOWNLOADS, STAND_IN_DOWNLOADS = uuid.UUID('374de290-123f-4565-9164-39c4925e467b'), 'NOCTQ_DOWNLOADS'  # The name that Windows has for that folder, and the one of the tests.
USUAL = {'圖片': uuid.UUID('33e28130-4e1e-4676-835a-98395c3bc3bb'), '桌面': uuid.UUID('b4bfcc3a-db2c-424c-b029-7fe99a87c641'), '文件': uuid.UUID('fdd39ad0-238f-46af-adb4-6c85480369c7')}


def _kernel():
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateFileW.restype, kernel.CloseHandle.argtypes = ctypes.c_void_p, [ctypes.c_void_p]
    kernel.DeviceIoControl.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_void_p]
    return kernel


def drives(network=False):
    """[(root, label)] of the disks that are there. Network drives come without a label and only when asked for, because one that is away holds everything up."""
    if (told := os.environ.get(STAND_IN)) is not None:
        return [tuple(one) for one in json.loads(told or '[]')]
    kernel, found = _kernel(), []
    for n in range(26):
        root = f'{chr(65 + n)}:\\'
        kind = kernel.GetDriveTypeW(root) if kernel.GetLogicalDrives() >> n & 1 else None
        if kind in (FIXED, REMOVABLE):
            label = ctypes.create_unicode_buffer(261)
            if kernel.GetVolumeInformationW(root, label, 261, None, None, None, None, 0):  # Not for an empty card reader.
                found.append((root, label.value))
        elif network and kind == NETWORK:
            found.append((root, ''))
    return found


def is_network(root):
    return os.name == 'nt' and _kernel().GetDriveTypeW(root) == NETWORK


def _known(folder):
    """Where Windows says that this folder is, or None."""
    if os.name != 'nt':
        return None
    shell, free, told = ctypes.WinDLL('shell32'), ctypes.WinDLL('ole32').CoTaskMemFree, ctypes.c_wchar_p()
    shell.SHGetKnownFolderPath.argtypes, free.argtypes = [ctypes.c_char_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_void_p], [ctypes.c_void_p]
    place = told.value if shell.SHGetKnownFolderPath(folder.bytes_le, 0, None, ctypes.byref(told)) == 0 else None
    free(told)
    return place


def downloads():
    """The folder for downloads, wherever the person has moved it. The home folder when there is none."""
    place = os.environ.get(STAND_IN_DOWNLOADS)
    if place is None:
        place = _known(DOWNLOADS)
    return Path(place) if place and os.path.isdir(place) else Path.home()


def usual():
    """[(name, path)] of the folders where pictures usually are. A test that has its own downloads never sees the others."""
    start, found = downloads(), [] if STAND_IN_DOWNLOADS in os.environ else [(name, path) for name, folder in USUAL.items() if (path := _known(folder)) and os.path.isdir(path)]
    return [*found, ('我的資料夾' if start == Path.home() else '下載', str(start))]


def disk(path):
    """The number of the physical disk that holds this path, or None. A cloud drive has none."""
    kernel, told, size = _kernel(), (ctypes.c_uint32 * 3)(), ctypes.c_uint32()
    handle = kernel.CreateFileW(f'\\\\.\\{os.path.splitdrive(os.path.abspath(path))[0]}', 0, 3, None, 3, 0, None)  # It only asks. No rights are needed.
    if handle in (None, ctypes.c_void_p(-1).value):
        return None
    try:
        return told[1] if kernel.DeviceIoControl(handle, 0x2D1080, None, 0, told, ctypes.sizeof(told), ctypes.byref(size), None) else None
    finally:
        kernel.CloseHandle(handle)


def places(*own):
    """[{'kind': 'google', 'onedrive' or 'disk', 'name', 'path', 'same'}]. same: on a disk of the workbench, whose folders are own."""
    if os.name != 'nt':
        return []
    found, others, disks = [], [], {disk(path) for path in own} - {None}
    for root, label in drives():
        cloud = next((root + name for name in CLOUD if os.path.isdir(root + name)), None)
        if cloud and re.search(r'Google Drive|@|\.\.\.$', label):  # "somebody@example.com - Google Drive". Windows cuts it after 32 letters.
            found.append({'kind': 'google', 'name': label.partition(' - ')[0] if '@' in label else '', 'path': os.path.join(cloud, FOLDER), 'same': False})
        else:
            others.append({'kind': 'disk', 'name': f'{root[:2]} {label}'.strip(), 'path': root + FOLDER, 'same': disk(root) in disks})
    one = {os.path.normcase(path): path for key in ('OneDriveConsumer', 'OneDriveCommercial', 'OneDrive') if (path := os.environ.get(key)) and os.path.isdir(path)}
    found += [{'kind': 'onedrive', 'name': Path(path).name.removeprefix('OneDrive').strip(' -'), 'path': os.path.join(path, FOLDER), 'same': False} for path in one.values()]
    return found + others


def kind_of(folder):
    """'google' or 'onedrive' when the program of a cloud drive takes the files on from here, or 'disk'."""
    text = os.path.normcase(folder)
    return next((place['kind'] for place in places() if place['kind'] != 'disk' and text.startswith(os.path.normcase(os.path.dirname(place['path'])))), 'disk')

"""Whether Windows waits for a restart. It may do that by itself in the night, and nobody is signed in afterwards.

Only two values of the registry are read. Without them, or on another system, there is nothing to tell."""
import os
import time

UPDATE = r'SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired'
HOURS = r'SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'
FRESH = 300  # Seconds. The page may ask as often as it likes.
STAND_IN = 'NOCTQ_RESTART'  # Only for tests, so that they do not depend on this computer: '' for no restart, or 9-3 for the hours in which a person uses it.
_known = None, 0


def read():
    """None when no restart waits, or the hours in which Windows does not restart by itself: (from, to), and () when they are not known."""
    if (told := os.environ.get(STAND_IN)) is not None:
        return tuple(map(int, told.split('-'))) if told else None
    try:
        import winreg
        winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, UPDATE).Close()
    except (ImportError, OSError):
        return None
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, HOURS) as key:
            hours = tuple(winreg.QueryValueEx(key, name)[0] for name in ('ActiveHoursStart', 'ActiveHoursEnd'))
        return hours if all(type(h) is int and 0 <= h < 24 for h in hours) and hours[0] != hours[1] else ()
    except OSError:
        return ()


def note():
    """What the page says beside the start of a long run. '' when nothing waits."""
    global _known
    text, until = _known
    if text is None or time.monotonic() >= until:
        hours = read()
        when = f'在 {hours[1]}:00 到 {hours[0]}:00 之間' if hours else ''
        text = '' if hours is None else f'Windows 更新後還沒重新開機，請先重新開機再開始。不然它可能{when}自己重開，工作就會中斷。'
        _known = text, time.monotonic() + FRESH
    return text

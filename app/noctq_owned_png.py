"""Ownership proofs for the PNG files one job wrote into the shared output folder.

A job may write up to three files: the render (_00001_), a padded copy (_00002_) and a
region composite (_00003_). Only files that still match their proof are ever deleted.
"""
import hashlib
import json
import os
import re
import stat
import uuid
from pathlib import Path

import noctq_stop

JOB = re.compile('[a-f0-9]{32}')


# Everything that changes the picture. Text, EXIF and time are not in this list.
PIXEL_CHUNKS = {b'IHDR', b'PLTE', b'IDAT', b'IEND', b'tRNS', b'gAMA', b'cHRM', b'sRGB', b'iCCP', b'sBIT', b'cICP', b'pHYs'}


def without_text(data):
    """The same PNG without prompt, workflow or other text. The compressed pixels are copied unchanged."""
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('not a PNG file')
    kept, at, kind = [data[:8]], 8, None
    while kind != b'IEND':
        kind, end = data[at + 4:at + 8], at + 12 + int.from_bytes(data[at:at + 4])
        if len(kind) < 4 or end > len(data):
            raise ValueError('incomplete PNG file')
        if kind in PIXEL_CHUNKS:
            kept.append(data[at:end])
        at = end
    return b''.join(kept)


def output_uid():
    # The board supplies its own new UUID. Standalone jobs keep their random prefix.
    jid = noctq_stop.job_id()
    return jid if JOB.fullmatch(jid) else uuid.uuid4().hex


def _file(jid, path, out):
    if not JOB.fullmatch(jid):
        return None
    p = Path(path)
    if not p.is_absolute() or not re.fullmatch('NoctQ_(?:Ref|Wide)_' + jid + r'_0000[123]_\.png', p.name):
        return None
    root = Path(out).resolve(strict=True)
    if p.parent != Path(out).absolute() or p.resolve(strict=True) != root / p.name:
        return None
    return p


def _identity(s):
    if (not stat.S_ISREG(s.st_mode) or not s.st_ino or s.st_nlink != 1 or
            getattr(s, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        return None
    return [s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns]


def _prove(jid, path, out, db):
    try:
        p = _file(jid, path, out)
        if not p:
            return None
        identity = _identity(p.lstat())
        if not identity:
            return None
        digest = hashlib.sha256()
        with p.open('rb') as f:
            if _identity(os.fstat(f.fileno())) != identity:
                return None
            header = f.read(8)
            if header != b'\x89PNG\r\n\x1a\n':
                return None
            digest.update(header)
            for chunk in iter(lambda: f.read(262144), b''):
                digest.update(chunk)
        if _identity(p.lstat()) != identity:
            return None
        scope = os.path.normcase(str(Path(db).resolve(strict=True)))
        return {'file': p.name, 'identity': identity, 'scope': hashlib.sha256(scope.encode()).hexdigest(),
                'sha256': digest.hexdigest()}
    except (ValueError, TypeError, OSError, KeyError, RuntimeError):
        return None


def proof(jid, result, out, db):
    return _prove(jid, result.get('image_path', ''), out, db)


def other_proofs(jid, result, out, db):
    """The render behind a composite or padded copy. It shows the same picture, so it goes with it."""
    final = Path(result['image_path'])
    names = [re.sub(r'_0000[123]_\.png$', f'_0000{n}_.png', final.name) for n in (1, 2, 3)]
    found = (_prove(jid, str(final.with_name(n)), out, db) for n in names if n != final.name)
    return [p for p in found if p]


def collect(connection, targets):
    """Read ownership inside the same transaction as trash revision validation."""
    targets, used, finished = set(targets), set(), {}
    for jid, status, result, options, reference in connection.execute('SELECT id, status, result, options, reference FROM jobs'):
        if jid in targets:
            if status == 'done' and result:
                finished[jid] = result
        else:
            # A job that stays may name the image or use this result as its base.
            for text in (result, options, reference):
                used.update(JOB.findall((text or '').lower()))
    files = []
    for jid, raw in finished.items():
        try:
            result = json.loads(raw)
        except ValueError:
            continue
        if jid not in used and isinstance(result, dict) and isinstance(result.get('owned_png'), dict):
            files.append((jid, result))
    return files, len(finished)


def _remove(jid, evidence, out, db):
    path = Path(out).absolute() / evidence['file']
    if _prove(jid, str(path), out, db) != evidence:
        return False
    try:
        p = _file(jid, str(path), out)
        if p and _identity(p.lstat()) == evidence['identity']:
            p.unlink()
            return True
    except (OSError, ValueError, RuntimeError):
        pass
    return False


def remove_confirmed(files, out, db):
    """Only called after SQLite commit. Keep every ambiguous or locked file."""
    removed = 0
    for jid, result in files:
        if _remove(jid, result['owned_png'], out, db):
            removed += 1
            for evidence in result.get('owned_more') or []:
                if isinstance(evidence, dict) and isinstance(evidence.get('file'), str):
                    _remove(jid, evidence, out, db)
    return removed

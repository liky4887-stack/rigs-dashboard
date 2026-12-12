#!/usr/bin/env python3
"""Inventory approved local ZIP archives without extracting or publishing originals.

Output is private: it contains the supplied files' paths and names. Nothing
in the output is accepted as an equipment match or a published document.
"""
import argparse
import datetime
import hashlib
import json
from pathlib import Path, PurePosixPath
import stat
import tempfile
import unicodedata
import zipfile

MAX_MEMBERS = 10000
MAX_MEMBER_BYTES = 64 * 1024 * 1024
MAX_UNCOMPRESSED = 2 * 1024 * 1024 * 1024
CONTENT_EXT = {'.pdf', '.doc', '.docx', '.xls', '.xlsx', '.jpg', '.jpeg', '.png'}


def sha_file(path):
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def safe_member(info):
    # Check both separator styles before ever opening a member. No file is
    # extracted: its private original path is preserved only in the inventory.
    normalized = info.filename.replace('\\', '/')
    parts = normalized.split('/')
    if normalized.startswith('/') or '..' in parts or ':' in parts[0]:
        return 'unsafe_path'
    if any(unicodedata.category(c) == 'Cc' for c in info.filename):
        return 'control_character'
    if stat.S_ISLNK(info.external_attr >> 16):
        return 'symbolic_link'
    if info.flag_bits & 1:
        return 'encrypted_member'
    if info.file_size > MAX_MEMBER_BYTES:
        return 'member_size_cap'
    if info.file_size > 1024 * 1024 and info.file_size > max(info.compress_size, 1) * 300:
        return 'expansion_ratio_cap'
    return None


def member_sha(archive, info):
    digest = hashlib.sha256()
    size = 0
    with archive.open(info) as member:
        while block := member.read(1024 * 1024):
            size += len(block)
            if size > MAX_MEMBER_BYTES or size > info.file_size:
                raise ValueError('expanded beyond declared size or cap')
            digest.update(block)
    if size != info.file_size:
        raise ValueError('expanded byte count does not match')
    return digest.hexdigest()


def inventory(paths):
    archives = []
    for path in paths:
        archive_hash = sha_file(path)
        with zipfile.ZipFile(path) as archive:
            members = archive.infolist()
            if len(members) > MAX_MEMBERS or sum(m.file_size for m in members) > MAX_UNCOMPRESSED:
                raise ValueError('archive exceeds inventory safety limits')
            for position, item in enumerate(members, 1):
                if item.is_dir():
                    continue
                record = dict(archive=path.name, archive_sha256=archive_hash, sequence=position,
                              original_path=item.filename, original_name=PurePosixPath(item.filename.replace('\\', '/')).name,
                              archive_timestamp_local=datetime.datetime(*item.date_time).isoformat(),
                              bytes=item.file_size, compressed_bytes=item.compress_size,
                              review_state='needs_review', detected_class=None, approved_asset_id=None)
                why = safe_member(item)
                if why:
                    record.update(review_state='quarantine', hold_reason=why)
                else:
                    try:
                        record['sha256'] = member_sha(archive, item)
                    except (ValueError, OSError, RuntimeError, NotImplementedError, zipfile.BadZipFile):
                        record.update(review_state='quarantine', hold_reason='unreadable_member')
                    suffix = PurePosixPath(record['original_name']).suffix.lower()
                    if record['review_state'] == 'needs_review' and suffix not in CONTENT_EXT:
                        record['hold_reason'] = 'format_requires_review'
                archives.append(record)
    group_by_hash = {}
    group_by_name = {}
    for row in archives:
        if row.get('sha256'):
            group_by_hash.setdefault(row['sha256'], []).append(row)
        key = unicodedata.normalize('NFKC', row['original_name']).casefold()
        group_by_name.setdefault(key, []).append(row)
    for duplicate in group_by_hash.values():
        if len(duplicate) > 1:
            for row in duplicate:
                row['identical_content_count'] = len(duplicate)
    for named in group_by_name.values():
        if len({r['sha256'] for r in named if 'sha256' in r}) > 1:
            for row in named:
                row['same_name_different_bytes'] = True
    return archives


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--private-output', required=True, type=Path)
    parser.add_argument('zip', type=Path, nargs='+')
    args = parser.parse_args()
    # No overwrite. Write restrictive mode from the instant the temp file exists.
    rows = inventory(args.zip)
    args.private_output.parent.mkdir(exist_ok=True, parents=True, mode=0o700)
    import os
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=args.private_output.parent) as temp:
        json.dump({'archive_member_count': len(rows), 'rows': rows}, temp, ensure_ascii=False, indent=2)
        temp.flush()
        os.link(temp.name, args.private_output)


if __name__ == '__main__':
    main()

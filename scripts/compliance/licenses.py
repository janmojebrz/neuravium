"""Offline installed-license inventory and redistributable notices; no downloads."""
from collections import Counter
import hashlib
import json
import os
import platform
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]

def sha(data):
    return hashlib.sha256(data).hexdigest()

def foreign_optional(entry):
    """Only demonstrably incompatible optional lock entries may be absent."""
    system = {'darwin':'darwin', 'linux':'linux', 'windows':'win32'}.get(platform.system().lower())
    cpu = {'aarch64':'arm64', 'arm64':'arm64', 'x86_64':'x64', 'amd64':'x64'}.get(platform.machine().lower())
    def excluded(values, actual):
        if not values or actual is None:
            return False
        positive = [v for v in values if not v.startswith('!')]
        return '!'+actual in values or bool(positive and actual not in positive)
    return entry.get('optional') is True and (excluded(entry.get('os'), system) or excluded(entry.get('cpu'), cpu))

def generate(root=ROOT):
    root=Path(root)
    lock=json.loads((root/'package-lock.json').read_text())
    files={}
    for folder,dirs,names in os.walk(root/'node_modules'):
        dirs[:]=sorted(d for d in dirs if d!='.bin')
        for name in sorted(names):
            if re.match(r'^(licen[cs]e|notice|copying|ofl)([.-]|$)',name,re.I):
                path=Path(folder)/name
                if path.is_symlink():continue
                data=path.read_bytes()
                # Full upstream notice texts, not summaries of their terms.
                files[str(path.relative_to(root))]={'sha256':sha(data),'text':data.decode('utf8')}
    manifest=root/'docs/compliance/license-resolutions.json'
    resolutions=json.loads(manifest.read_text())['packages'] if manifest.exists() else {}
    packages=[];absent=[];resolved=set();inapplicable=[]
    for key,entry in sorted(lock['packages'].items()):
        if not key:continue
        file=root/key/'package.json'
        if not file.exists():
            absent.append(key)
            if key in resolutions:
                resolution=resolutions[key]
                if resolution['version']!=entry.get('version') or resolution['integrity']!=entry.get('integrity'):
                    raise ValueError('Stale supplemental license resolution: '+key)
                if not foreign_optional(entry):
                    raise ValueError('Supplemental resolution references an absent applicable package: '+key)
                inapplicable.append(key)
            continue
        m=json.loads(file.read_text());license=m.get('license')
        if isinstance(license,dict):license=license.get('type')
        notices=[p for p in files if p.startswith(key+'/') and '/node_modules/' not in p[len(key)+1:]]
        if not notices:
            # Some publishers put their licensing statement in a README instead.
            for candidate in sorted((root/key).glob('README*')):
                data=candidate.read_bytes()
                if re.search(rb'license|licence|copyright',data,re.I):
                    relative=str(candidate.relative_to(root))
                    files[relative]={'sha256':sha(data),'text':data.decode('utf8')}
                    notices.append(relative)
        packaged=bool(notices)
        if key in resolutions:
            resolution=resolutions[key]
            if resolution['version']!=m.get('version') or resolution['integrity']!=entry.get('integrity'):
                raise ValueError('Stale supplemental license resolution: '+key)
            for relative,expected in resolution['artifact_sha256'].items():
                if sha((root/key/relative).read_bytes())!=expected:
                    raise ValueError('Supplemental license artifact mismatch: '+key+'/'+relative)
            for relative,expected in resolution['notice_sha256'].items():
                path=(root/relative).resolve()
                if not path.is_relative_to((root/'public/licenses').resolve()):
                    raise ValueError('Supplemental notice must be in public/licenses')
                data=path.read_bytes()
                if sha(data)!=expected:raise ValueError('Supplemental notice hash mismatch: '+relative)
                files[relative]={'sha256':sha(data),'text':data.decode('utf8')}
                notices.append(relative)
            resolved.add(key)
        packages.append({'path':key,'name':m.get('name'),'version':m.get('version'),'license':license,'dev':bool(entry.get('dev')),'optional':bool(entry.get('optional')),'repository':m.get('repository'),'integrity':entry.get('integrity'),'packaged_notice_found':packaged,'supplemental_resolution':key in resolved,'notices':notices})
    if set(resolutions)!=resolved|set(inapplicable):raise ValueError('Supplemental resolution references an absent package')
    texts=['Neuravium — third-party software notices','Generated offline from the installed lockfile. Original copyright/license texts follow.','This file does not license Neuravium code or research/coordinate data.','Includes development and vendored notices conservatively; inclusion does not mean every component ships to browsers.','Do not remove upstream license files when redistributing dependencies. Native LGPL/MPL redistribution needs separate source/relinking review.','']
    for key,item in sorted(files.items()):texts.extend(['='*72,key,'SHA-256: '+item['sha256'],'='*72,item['text'],''])
    public=root/'public/THIRD_PARTY_NOTICES.txt';public.write_text('\n'.join(texts))
    result={'scope':'Installed packages, including development dependencies and bundled upstream notices; absent optional platforms are not audited binaries.','lock_sha256':sha((root/'package-lock.json').read_bytes()),'installed':len(packages),'license_counts':dict(sorted(Counter(p['license'] or 'UNDECLARED' for p in packages).items())),'absent_optional_or_uninstalled':absent,'packages':packages,'notice_files':{k:{'sha256':v['sha256']} for k,v in sorted(files.items())},'public_notice_sha256':sha(public.read_bytes()),'missing_license_declaration':[p['path'] for p in packages if not p['license']],'missing_packaged_notice':[p['path'] for p in packages if not p['packaged_notice_found']],'missing_notice_coverage':[p['path'] for p in packages if not p['notices']]}
    result['inapplicable_platform_resolutions']=inapplicable
    (root/'docs/THIRD_PARTY_LICENSES.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({k:result[k] for k in ['installed','license_counts','missing_license_declaration','missing_packaged_notice','missing_notice_coverage']},indent=2))
    return result

if __name__=='__main__':generate()

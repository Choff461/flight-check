#!/usr/bin/env python3
"""Stamp a new build number on the page and every file it loads.  python3 tools/set-build.py 2026-12-24.2"""
import re,sys,pathlib
p=pathlib.Path(__file__).parent.parent/'index.html'; t=p.read_text(); b=sys.argv[1]
old=re.search(r'const BUILD = "([^"]+)"',t).group(1)
p.write_text(t.replace('?v='+old,'?v='+b).replace(f'const BUILD = "{old}"',f'const BUILD = "{b}"')); print(old,'->',b)

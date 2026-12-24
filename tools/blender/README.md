# Flight Check scene assets

Everything in `assets/scenes/` is generated from these scripts. The aircraft are original parametric models with no logos, lettering or decals.

- `models.py`: aircraft (M4TD, M3TD, M400, M300, Mavic 3, Elios 3), the L3 payload, Dock 3, Dock 2, and the plant kit
- `render.py`: scenes, dark and light lighting, cameras, WebP export, and `scenes.js`
- `models.blend`: the model library, ready to open in Blender

## Setup

    pip install bpy pillow numpy        # Blender as a Python module. Built with bpy 5.3 on Python 3.13

## Commands (run from the repo root)

    python3 tools/blender/render.py --list                                   # every asset name
    python3 tools/blender/render.py --all                                    # full render, about 40 minutes on 2 CPU cores
    python3 tools/blender/render.py --all --preview                          # half resolution, about 8 minutes
    python3 tools/blender/render.py --only wx-bg-dock3-dark,ac-m4td-light    # selected assets
    python3 tools/blender/render.py --blend                                  # rebuild models.blend

Each asset is written at full size and at half size (`-s`). WebP quality steps down until the size limit is met.

## scenes.js

- `wx.ac[id]`: aircraft cutout box as fractions of the 16:9 frame
- `ld[target].P`: 3x4 matrix, row-major, from scene metres (X, Y, Z, 1) to (u, v, w). Divide by w for 0..1 image position, v down
- `ld[target].prof`: surface height along X at Y = 0. For `line` it is a simplified tower outline and `wires` lists the conductor positions
- `ld[target].z`: lens height for the lowest and highest flight setting. This is for drawing only, not the real flight height
- `sprite.lens`: where the beam leaves the L3 in the M400 cutout

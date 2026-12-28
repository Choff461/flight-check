# Checks

The baseline in `baseline/outputs.json.gz` was captured from the app before the redesign (commit f96dbc4): 9,618 weather cases, 192 missing-data cases and all 440 LiDAR setups. All data here is synthetic.

    npm i playwright                      # needs Chrome at /usr/bin/google-chrome
    git show f96dbc4:index.html > /tmp/base.html
    python3 tests/make-kmz.py
    node tests/capture.cjs index.html /tmp/new.json && python3 tests/compare.py /tmp/new.json
    node tests/app.cjs /tmp/base.html     # converter, themes, selection, keyboard, touch size, contrast
    node tests/wind.cjs                   # timeline, dock and flight-height wind, hour comparison
    node tests/screen.cjs                 # one-screen desktop view and leaving it up all day
    node tests/air.cjs                    # airspace: what is found, missing FAA data, never "Clear"
    node tests/source.cjs                 # calls used per day, a full daily limit, the backup weather, what is said when nothing loads
    node tests/shots.cjs shots            # full-page screenshots

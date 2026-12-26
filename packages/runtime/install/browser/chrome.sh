#!/bin/sh
# Steel starts Chromium through this. Pages run in another group than Steel, with no rights left, so start.sh's rules keep them off localhost.
exec setpriv --regid 1000 --clear-groups --inh-caps=-all --ambient-caps=-all /usr/bin/chromium "$@"

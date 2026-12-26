#!/bin/sh
set -u
printf 'This deletes every agent and all OpenHut data. It cannot be undone. Type "uninstall" to go on: '
read -r answer || answer=
[ "$answer" = uninstall ] || { echo 'Nothing removed.'; exit 1; }
D=docker; docker info >/dev/null 2>&1 || D="sudo docker"
$D rm -f openhut openhut-proxy openhut-browser openhut-previous openhut-updater openhut-updater-old openhut-runtime openhut-runtime-previous openhut-runtime-update openhut-up >/dev/null 2>&1
$D volume rm openhut openhut-data openhut-docker openhut-proxy openhut-browser openhut-fence openhut-runtime openhut-runtime-data >/dev/null 2>&1
$D network rm openhut >/dev/null 2>&1
echo 'OpenHut is removed. Docker stays installed.'

#!/bin/sh

cleanup() {
    kill "$XVFB_PID" "$X11VNC_PID" 2>/dev/null || true
    wait "$XVFB_PID" "$X11VNC_PID" 2>/dev/null || true
}
trap cleanup EXIT

rm /tmp/.X*-lock || true

Xvfb :99 -ac -screen 0 600x1000x16 -listen tcp &
XVFB_PID=$!
x11vnc -rfbport 5910 -shared -forever -noxdamage -display :99 -nopw -loop -xkb &
X11VNC_PID=$!

rm -rf /data/userdata/Singleton* || true

# Keep node a background child: exec or a foreground child would skip the EXIT trap (Xvfb / x11vnc cleanup).
terminated=0
node dist/main.js &
APP_PID=$!
trap 'terminated=1; kill -TERM "$APP_PID" 2>/dev/null || true' TERM INT
wait "$APP_PID"
status=$?
if [ "$terminated" -eq 1 ]; then
    # A signal interrupts the first wait; wait again for node's real status.
    wait "$APP_PID"
    status=$?
fi
exit "$status"

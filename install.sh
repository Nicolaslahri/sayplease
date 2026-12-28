#!/bin/sh
# Puts SayPlease in place for this user. Can be run again. Needs no root. The wallet itself lives in ~/.local/share/sayplease and is never touched here.
set -eu
here=$(dirname "$(readlink -f "$0")"); cfg=${XDG_CONFIG_HOME:-$HOME/.config}; data=${XDG_DATA_HOME:-$HOME/.local/share}
if [ ! -x "$here/.venv/bin/python" ]; then
  if command -v uv >/dev/null; then uv venv -q --python 3.13 "$here/.venv"; uv pip install -q --python "$here/.venv/bin/python" PySide6 cryptography
  else python3 -m venv "$here/.venv"; "$here/.venv/bin/pip" install -q PySide6 cryptography; fi
fi
id=$(sed -n 's/^EXT_ID = "\([a-p]*\)".*/\1/p' "$here/sayplease/ext_id.py")
mkdir -p "$cfg/systemd/user" "$data/applications" "$data/icons/hicolor/256x256/apps" "$HOME/.local/bin"
cat > "$cfg/systemd/user/sayplease.service" <<U
[Unit]
Description=SayPlease, the wallet
After=graphical-session.target

[Service]
WorkingDirectory=$here
ExecStart=$here/.venv/bin/python -m sayplease.engine
Restart=on-failure
RestartSec=3
LimitCORE=0
NoNewPrivileges=yes
UMask=0077

[Install]
WantedBy=default.target
U
cat > "$data/applications/sayplease.desktop" <<U
[Desktop Entry]
Type=Application
Name=SayPlease
Comment=Your passwords, codes and passkeys
Exec=$here/bin/sayplease open
Icon=sayplease
Categories=Utility;Security;
StartupWMClass=sayplease
U
cp "$here/ext/i256.png" "$data/icons/hicolor/256x256/apps/sayplease.png"
ln -sfn "$here/bin/sayplease" "$HOME/.local/bin/sayplease"
for b in google-chrome chromium BraveSoftware/Brave-Browser; do
  [ -d "$cfg/$b" ] || continue
  mkdir -p "$cfg/$b/NativeMessagingHosts"
  printf '{"name":"sayplease.host","description":"SayPlease, the wallet","path":"%s","type":"stdio","allowed_origins":["chrome-extension://%s/"]}\n' "$here/bin/sayplease-host" "$id" > "$cfg/$b/NativeMessagingHosts/sayplease.host.json"
done
systemctl --user daemon-reload
systemctl --user enable sayplease.service >/dev/null 2>&1
systemctl --user restart sayplease.service
echo "SayPlease runs. Folder for Chrome: $here/ext"

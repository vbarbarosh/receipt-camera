# Troubleshooting

- The header shows when the page last changed, by the laptop's clock (e.g.
  2026/12/22 13:24:05). After a change, run `bin/build` and `bin/run` again (a
  server run from the sources needs neither) and refresh the page: the new time
  proves the phone runs the new copy.
- The phone reports diagnostics to the server terminal as `[...][phone_report]`
  lines — check them first when something misbehaves.
- If the phone can't reach the laptop, check the laptop firewall allows the
  port (`sudo ufw allow 8080/tcp` on Ubuntu).
- If your laptop's IP changes (DHCP), the home-screen icon points at a dead URL
  — give the laptop a static IP / DHCP reservation in the router, or re-add the
  icon.

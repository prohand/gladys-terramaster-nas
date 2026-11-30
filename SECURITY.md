# Security policy

## Supported versions

Only the latest release of the TerraMaster NAS integration receives security fixes. Update
the integration from Gladys before reporting a problem.

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub: open the [Security tab](https://github.com/prohand/gladys-terramaster-nas/security)
of this repository, then **Report a vulnerability**.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is published
once users can update.

## How the integration handles your NAS credentials

The TOS user and password are stored by Gladys in the integration configuration
and only sent to the NAS address you configure, on your local network. The
password travels RSA-encrypted, like in the TOS web interface, and is never
written to the logs. The TOS web interface runs over plain HTTP on port 8181:
keep the NAS on a trusted network, and prefer a dedicated non-administrator TOS
account if you do not need to change the fan mode from Gladys.

## Scope

In scope: the code of this repository and the Docker image it publishes.

Out of scope: Gladys Assistant itself (report to
[GladysAssistant/Gladys](https://github.com/GladysAssistant/Gladys/security)) and
the third-party services and APIs this integration talks to, including the
TerraMaster TOS firmware (report to TerraMaster).

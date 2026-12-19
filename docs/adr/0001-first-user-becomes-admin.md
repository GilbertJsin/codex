# The first User on an empty instance becomes the Admin

Sign-up is closed by default, and `ADMIN_USER_ID` only promotes an existing User, and only while no Admin exists. On a fresh install that leaves nobody able to get in. So while the instance has zero Users, Sign-up is open regardless of the setting, and that first User becomes the Admin. Once any User exists the rule never fires again, so choosing the Admin by `_id` (never by username) still protects every instance that has Users. We accept the small risk of someone on the LAN racing the owner to the first Sign-up on a fresh install.

## Considered Options

- **Manual bootstrap**: open Sign-up, sign up, copy the `_id` into `ADMIN_USER_ID`, restart, close Sign-up. Safe, but five steps that are easy to get wrong.
- **`ADMIN_USER_ID` re-promotes on every start** (the old behaviour): dropped because it undoes any demotion made through the admin screen at the next restart.

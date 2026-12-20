# morii VTT

A self-hosted virtual tabletop for running tabletop RPG campaigns with a small, trusted group of people.

## People and roles

**User**:
A person with an account on this instance.
_Avoid_: Family member, account

**Admin**:
A **User** with instance-wide management rights over other **Users**.
_Avoid_: Owner, superuser

**Campaign Owner**:
The **User** who created a **Campaign** and controls it.
_Avoid_: Owner (on its own), GM

**Player**:
A **User** who has joined a **Campaign** through its invite. A **Campaign Owner** is never a **Player** in their own **Campaign**.
_Avoid_: Member, participant

**Sign-up**:
A person creating their own **User**.
_Avoid_: Registration, account creation

**Account Creation**:
An **Admin** creating a **User** for someone else, with a **Temporary Password**.
_Avoid_: Sign-up, invite

## Campaigns

**Campaign**:
An ongoing tabletop game, run by one **Campaign Owner** and joined by **Players**.
_Avoid_: Game, room

## Access

**Session**:
One signed-in device for a **User**, covering both Codex and **Torchlit** on that device. A **User** can hold several at once. Signing out of either app ends it, and so signs the **User** out of both apps on that device.
_Avoid_: Login, device

**Password Change**:
A **User** replacing their own password.
_Avoid_: Password reset

**Password Reset**:
An **Admin** setting another **User**'s password to a **Temporary Password** and ending all of that **User**'s **Sessions**. Someone on the host can do the same for any **User** with `yarn reset-password`, for when no other **Admin** can.
_Avoid_: Password change

**Temporary Password**:
A password set in a **Password Reset** or by an **Admin** in an **Account Creation**, which its **User** must replace through a **Password Change** before doing anything else.
_Avoid_: One-time password, reset code

## Neighbouring apps

**Torchlit**:
The map and fog-of-war app used alongside Codex at the table. It trusts Codex to say who a **User** is, but can never sign anyone in by itself.
_Avoid_: Map app, VTT

**Torchlit Sign-in**:
A **User** signing in to **Torchlit** by being sent to Codex and back. It joins the device's existing **Session**, or the **User** signs in to Codex first if there is none. Passwords are only ever typed into Codex.
_Avoid_: SSO, OAuth login

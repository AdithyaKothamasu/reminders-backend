# Reminders App – Backend Requirements (Convex)

## Overview

This document defines the backend requirements for a **cross‑platform, offline‑first reminders application** using **Convex** as the backend.

The backend is responsible for:
- Authentication & user identity
- Reminder data modeling
- Real‑time + offline‑safe sync
- Notifications orchestration
- Shared lists & permissions
- Supporting multiple clients (Expo mobile, Electron desktop)

---

## Tech Stack

- **Backend**: Convex
- **Auth**: Email magic link (Convex Auth)
- **Clients**:
  - Mobile: Expo (iOS + Android)
  - Desktop: Electron (Windows + macOS)
- **Sync Model**: Real‑time with offline reconciliation (last‑write‑wins)

---

## Core Design Principles

- Offline‑first
- Real‑time sync across devices
- Feature‑driven ownership
- Explicit conflict resolution
- Minimal but extensible schema

---

## Data Models (Convex Tables)

### 1. users
Stores authenticated users.

```ts
users {
  _id: Id<"users">
  email: string
  name?: string
  createdAt: number
}

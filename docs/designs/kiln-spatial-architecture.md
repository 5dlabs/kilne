# Kiln: Spatial, Multi-Modal & Remote Compute Architecture

> Hardware-agnostic voice-first AI coding platform spanning **VR (Meta Quest)**, **AR Display Glasses**, **Mobile (iOS/Android)**, **Desktop**, **Web**, and **In-Car (Tesla / Bluetooth Voice)** — backed by on-demand **Omarchy Linux VMs** and BYO multi-provider coding agents.

## Spatial Concept Preview (Placeholder)

[![Kiln Spatial Concept Preview](./assets/kiln-spatial-concept-poster.png)](./assets/kiln-spatial-concept.mp4)

- **Concept video:** [kiln-spatial-concept.mp4](./assets/kiln-spatial-concept.mp4)

## 1. Core Architecture Split

| Layer                       | Where It Runs                                                                                                    | Responsibilities                                                                                                                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Spatial / Client Shell**  | Meta Quest (Horizon OS), AR Glasses (RayNeo X3 Pro, Vuzix Ultralite Pro OEM), Mobile (iOS/Android), Desktop, Web | UI, floating spatial panels, HUD mode, LiveKit Superbot audio/captions, hand-gesture input, optional ultra-low-latency local edge tasks (VAD, echo guard, System-1 voice routing such as Liquid `d1-omni-600M`). |
| **Shared Client Runtime**   | `packages/client-runtime` + `packages/contracts`                                                                 | WebSocket protocol, auth/pairing, LiveKit Named Talk reconnect supervisor, thread/worker state projections.                                                                                                      |
| **Compute & Orchestration** | Remote **Omarchy Linux VMs** (`omarchy-spaces-operator` / KubeVirt) or local Mac/Linux host                      | T3 Server, multi-provider coding agents (Antigravity, Claude, Cursor, Codex, OpenClaw, Hermes), git worktrees, builds, containers, and **Computer Space** (`cua-spacesd`) desktop streaming.                     |

## 2. One Codebase Across Every Surface

- **iOS, Android, Meta Quest & Android AR Glasses (`apps/mobile` via Expo):**
  - Single Expo / React Native codebase targeting ARM64 Android APKs.
  - **Meta Quest MVP:** Sideloaded 2D Spatial Panel APK (`resizeableActivity="true"`, no hard Google Play Services dependency) running in Horizon OS floating passthrough windows.
  - **Compact HUD / Glasses Mode:** Same Expo APK pared down to a non-obstructive peripheral HUD (voice orb, live captions, active worker status pill, quick Approve/Hold controls) reusable across Quest passthrough, **RayNeo X3 Pro**, and **Vuzix Ultralite Pro OEM**.
- **Web, Desktop & Tesla Screen (`apps/web`, `apps/desktop`):**
  - Shared `packages/client-runtime` core.
  - **Tesla:** Web app in Tesla's Chromium browser while parked/charging + hands-free LiveKit Superbot voice via phone Bluetooth while driving. Ready to benefit automatically when Tesla ships native phone/laptop screen casting.

## 3. Signature Spatial Features (MVP → Next)

1. **One-Click Floating Omarchy Computer:**
   - Triggered from VR passthrough via click, gesture, or voice → calls `omarchy-spaces-operator` (`/v1/environments`) to provision or wake an Omarchy KubeVirt VM and streams its Hyprland desktop directly into a floating spatial panel.
   - **Desktop streaming options:** Built-in **Cua `cua-spacesd`** today; optional **Sunshine + Moonlight XR / Deskray** integration for 90–120 Hz ultra-low-latency Linux/Hyprland desktop streaming on Quest 3.
2. **Quest Hand Gestures → Omarchy / Hyprland Hotkeys:**
   - Because Omarchy runs Hyprland, window management, workspaces, and launchers are already hotkey / `hyprctl dispatch` driven.
   - Map Quest hand gestures (pinch, swipe, palm-flip) over the WebSocket / `cua-driver` bridge straight to Omarchy hotkeys (workspace switching, app launcher, focus, approvals).
3. **Lifelike Superbot Embodiment (LiveKit Agents):**
   - **Phase 1 (Plug-and-play):** LiveKit Agents real-time video avatar integration (Tavus, HeyGen, Beyond Presence, Simli, Hedra) streaming a lip-synced video track into a floating Quest panel or mobile view.
   - **Phase 2 (Spatial 3D):** VRM / 3D avatar driven by LiveKit live audio + visemes anchored beside floating code and terminal panels in passthrough.

## 4. Hardware Strategy (Hardware-Agnostic)

Rather than locking distribution to a single smart-glasses SKU, Kiln is hardware-agnostic:

- **MVP / Immediate:** **Meta Quest** (in hand; native Android APK sideloading + passthrough multi-panel & HUD modes).
- **Near-term AR Glasses:** **RayNeo X3 Pro** (zero-MOQ retail full-color Android waveguide) and **Vuzix Ultralite Pro OEM** (white-label OEM path).
- **Everyday Carry:** **iOS / Android**, **Desktop / Web**, and **Tesla** (browser + Bluetooth voice).

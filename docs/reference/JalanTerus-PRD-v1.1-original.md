# JalanTerus: Product Requirements Document

| Field | Value |
| --- | --- |
| Version | 1.1 |
| Prepared | 2 December 2026, Asia/Kuala_Lumpur; revised 3 December 2026 |
| Product | JalanTerus |
| Document language | English |
| Intended readers | Product owner, designers, developers, QA testers, and AI coding assistants |
| Platform baseline | Android, following the supplied architecture diagram; minimum supported version requires engineering confirmation |
| Status | Owner-confirmed product rules, plus adopted working defaults for previously open decisions so system design can proceed. Defaults may change during development. |
| Implementation status | This document specifies intended behaviour; it does not claim that the app or its integrations are already implemented |

## How to use this document

The owner's latest feature specification and decisions are the source of truth for product behaviour. Functional requirements below preserve those decisions. Items explicitly labelled **Proposed** are recommendations added to make implementation and testing practical. Items marked **Decision required** or **Dependency gate** must be resolved before the affected capability can be declared complete. Items labelled **Adopted default** close a previously open decision with a working choice; they can be changed during development without reopening the owner rules in Section 5.

Requirement IDs provide stable references for design tasks, development work, and acceptance tests. A feature being in scope does not mean its technical feasibility has already been demonstrated.

## Contents

1. [What: product definition](#1-what-product-definition)
2. [Who: target users and jobs](#2-who-target-users-and-jobs)
3. [Why: problems and desired outcomes](#3-why-problems-and-desired-outcomes)
4. [Scope and priorities](#4-scope-and-priorities)
5. [Product rules and permissions](#5-product-rules-and-permissions)
6. [Functional requirements](#6-functional-requirements)
7. [Flow: end-to-end user journeys](#7-flow-end-to-end-user-journeys)
8. [State and consistency model](#8-state-and-consistency-model)
9. [Data requirements](#9-data-requirements)
10. [Integrations and feasibility gates](#10-integrations-and-feasibility-gates)
11. [Quality, privacy, and reliability](#11-quality-privacy-and-reliability)
12. [Success metrics](#12-success-metrics)
13. [Failure and recovery behaviour](#13-failure-and-recovery-behaviour)
14. [Acceptance and validation plan](#14-acceptance-and-validation-plan)
15. [Recommended delivery sequence](#15-recommended-delivery-sequence)
16. [Remaining implementation decisions](#16-remaining-implementation-decisions)
17. [Definition of done](#17-definition-of-done)

## 1. What: product definition

JalanTerus is a navigation and convoy coordination app that helps people travel together, stay aware of one another's positions, agree on destinations and stops, and coordinate assistance during a journey.

The product combines three modes:

| Mode | What the user can do | Control model |
| --- | --- | --- |
| Solo | Navigate independently to a destination with optional stops. | The solo user controls their navigation. |
| Convoy | Join a trip room, follow one shared convoy route, view live member locations, and vote on changes. | Members propose and vote; the host manages the room and resolves inconclusive votes. |
| Co-Pilot | Share a solo navigation session with one passenger in the same vehicle. | The passenger proposes changes; the driver must tap Approve before changes apply. |

Supporting capabilities include an AI destination assistant, emergency SOS, a host-managed Spotify playlist experience, and an optional group voice feature named Walkie-Talkie.

The key product distinction is coordinated travel: a shared route and decision process for a convoy, alongside a separate driver-approved navigation session for one vehicle.

## 2. Who: target users and jobs

The audiences below are derived from the owner's concept. They are product hypotheses, not claims based on completed market research.

| User | Situation | Job to be done |
| --- | --- | --- |
| Convoy host | Organizes friends or a group travelling in several vehicles. | Gather participants, manage entry, coordinate decisions, and keep the trip organized. |
| Convoy driver or rider | Follows the group in a car or on a motorcycle. | Follow the agreed route and see whether others have fallen behind. |
| Convoy passenger | Participates in a vehicle travelling with the group. | Suggest stops, vote, read updates, and help coordinate the journey. |
| Solo driver with a passenger | Wants navigation assistance without sharing one phone. | Let one passenger search and propose changes while retaining approval control. |
| Undecided group | Cannot agree on somewhere to eat or visit. | Get relevant suggestions, discuss them, and choose a destination through one vote. |
| Member needing help | Becomes separated or experiences a problem. | Find a way back or notify the group and coordinate assistance. |

Every eligible convoy member has one vote. Passengers do not receive fewer voting rights than drivers, and voting is per person rather than per vehicle.

## 3. Why: problems and desired outcomes

| Problem hypothesis | Product response | Desired outcome |
| --- | --- | --- |
| Travellers become separated and cannot easily see the group's position. | Shared live locations and personal recovery navigation. | Members can identify separation and choose how to reconnect. |
| Different people change destinations or follow different routes. | One canonical convoy route with voted changes. | Everyone understands the active route and agreed stops. |
| Groups spend too long deciding where to go. | AI-assisted preference gathering, recommendations, and voting. | The group can reach an understandable decision. |
| Navigation depends on one phone in a vehicle. | QR-based Co-Pilot sessions with driver approval. | A passenger can help without taking away driver control. |
| Requests for help are scattered across messages or calls. | Persistent SOS with visible responses and resolution. | The group knows who needs help and who is responding. |
| Voice is difficult or unwanted for some members. | Buttons and text for core interactions. | Participation remains possible without speaking or hearing audio. |

### Goals

- Make group navigation and route decisions understandable across members' devices.
- Preserve the distinction between a shared convoy route and an individual's temporary route.
- Make entry, reconnection, voting, and emergency states predictable.
- Help a group choose destinations without requiring repeated approval steps.
- Keep core tasks usable with voice disabled.

### Validation questions

Before wider release, observe users completing room entry, a route vote, a separated-member recovery, Co-Pilot approval, and an SOS drill. Confirm whether they understand the result and can complete each task without explanation. Numerical baselines have not yet been established.

## 4. Scope and priorities

### 4.1 Committed product scope

| Capability | Scope | Delivery note |
| --- | --- | --- |
| Solo navigation | Core | Foundation for both Co-Pilot and convoy navigation. |
| Convoy rooms, entry settings, and verification | Core | Includes the 100-metre first-join rule and persistent room-specific verification. |
| Live location sharing | Core | Target refresh interval approximately 3-5 seconds under supported conditions. |
| Shared routes, proposals, and voting | Core | Includes fixed voter lists, most-votes-wins results, deadlines, and host fallback. |
| Separated-member navigation | Core | Individual routes must not overwrite the convoy route. |
| Co-Pilot | Core | Separate session; one passenger; driver approval; QR required for each new connection. |
| AI destination assistant | Core differentiator | Text, speech, shared recommendations, and the ordinary route-voting process. Runtime integration must pass a feasibility gate. |
| Emergency SOS | Core | Persistent lifecycle, member responses, optional navigation, and background notification support. |
| Spotify experience | Core product intent; integration-gated | Host-only editing and playback control; per-member listening choice. Cross-phone delivery requires validation. |
| Buttons and text alternatives | Core | Required for voting, AI, host actions, and other relevant controls. |
| Walkie-Talkie group call | Optional after core features | Includes host mute controls, speaking indicators, and temporary speaking permissions for voting/AI sessions. |

The build sequence in Section 15 is proposed. It does not silently remove any core capability from the agreed product scope. A release that excludes an integration must identify that exclusion explicitly.

### 4.2 Outside this release scope

- Multiple simultaneous co-pilots in one Co-Pilot session.
- Exact synchronized music playback across all phones.
- Indefinitely open voting rounds.
- Automatic changes to the shared route because one member takes a private detour.
- Automatic emergency-service dispatch; the confirmed SOS workflow coordinates room members.
- Offline synchronization between disconnected phones. Reconnection restores current shared state; full offline navigation is not specified.
- iOS, monetization, and public social-network features, unless separately approved.

## 5. Product rules and permissions

### 5.1 Rules that must remain true

1. Every first-time convoy-room join requires being within 100 metres of the host, including entry through a link or code.
2. Verified membership belongs to one room and survives leaving, distance changes, and disconnection.
3. A convoy has one shared route. Individual assistance does not replace it.
4. Any room member can propose a route change; normal changes require a winning vote.
5. Each round freezes its voter list. Departures do not remove eligibility or invalidate submitted votes.
6. The option receiving the most valid votes wins. Non-responses count towards neither side.
7. Every round has a finite deadline. Only the host can end Free Control early.
8. Host fallback applies to tied or inconclusive results; it is not unrestricted permission to overturn a clear rejection.
9. Co-Pilot is separate from a convoy room, has one passenger slot, and requires driver approval for route changes.
10. Every new Co-Pilot connection requires a QR scan, including after voluntary departure or removal.
11. Dismissing an SOS alert does not resolve it. Only the sender or host can end it.
12. Permission to speak never automatically activates a microphone. Core participation supports buttons and text.

### 5.2 Permission matrix

| Action | Convoy host | Ordinary convoy member | Co-Pilot driver | Connected co-pilot |
| --- | --- | --- | --- | --- |
| Manage convoy entry and invitation settings | Yes | No | Only if also the convoy host | No authority from Co-Pilot role |
| Propose a convoy route change | Yes | Yes | Only if also a room member | Only if independently a room member |
| Vote in a convoy round | If on frozen voter list | If on frozen voter list | Only through room membership | Only through room membership |
| End Free Control early | Yes | No | Only if also the convoy host | No |
| Resolve an inconclusive convoy vote | Yes | No | Only if also the convoy host | No |
| Edit shared Spotify playlist and control group playback | Yes | No | No authority from driver role alone | No |
| Approve a Co-Pilot route change | No authority from host role alone | No | Yes, by tapping Approve | No |
| Remove co-pilot or end Co-Pilot session | No authority from host role alone | No | Yes | Can leave their own connection |
| End another member's SOS | Yes, with extra confirmation | No | Only if also host | No authority from Co-Pilot role |
| End own SOS | Yes | Yes | Through room membership | Through room membership |

Roles are contextual. Convoy-room verification does not grant access to a Co-Pilot session or to another room.

## 6. Functional requirements

### 6.1 Navigation

- **NAV-01:** Provide map-based navigation to a selected destination with optional stops in Solo Mode.
- **NAV-02:** Display the same active convoy route, destination, stops, and shared ETA information across room members' devices after an approved update.
- **NAV-03:** Offer Return to Convoy Route and Use My Own Route to a separated member. The second option leads to the convoy destination through a suitable individual route.
- **NAV-04:** Keep individual recovery, private routing, and voluntary navigation to an SOS sender separate from the canonical convoy route.
- **NAV-05 (Adopted default):** The canonical convoy route consists of a route ID and version, destination, ordered stops, origin (the host's latest valid location when the route is applied), a display polyline, and ETA. Every member navigates to the same destination and stops. Identical turn-by-turn paths on every device are not guaranteed, because members start from different positions and the navigation SDK may reroute; see the Section 10 navigation gate. Supported transport modes are car and motorcycle (two-wheeler), subject to provider support in Malaysia.

### 6.2 Convoy room entry and membership

- **ROOM-01:** Allow a host to create a room and users to find or access it through nearby discovery, a room code, or an invitation link. Invitation links use Android App Links on a project-controlled domain, with a custom-scheme fallback. Firebase Dynamic Links is discontinued and must not be used. A link opens the app only if it is installed.
- **ROOM-02:** Enforce distance of at most 100 metres from the host for every first-time entrant. Show a clear move-closer message when the requirement is not met.
- **ROOM-03:** Support host approval of individual requests and Accept All for pending requests.
- **ROOM-04:** Support Approval Required, Anyone with the Link, and Link Access Disabled invitation settings. The first two retain first-join proximity enforcement; disabling links stops new link-based entry.
- **ROOM-05:** Persist verified membership for that room. Returning members do not repeat proximity validation or approval.
- **ROOM-06:** Restore current room information after reconnection. Verification for one room must not authorize first entry into another.
- **ROOM-07 (Adopted default):** Nearby discovery runs only through trusted backend lookup. It returns room name, room code, and host display name for Active rooms whose host is within about 200 metres of the requester's valid location. It never returns host coordinates. The discovery index is unreadable by clients.
- **ROOM-08 (Adopted default):** A room is Active or Ended. The host can end the room at any time. A room ends automatically after 24 hours without any member presence or location activity. Ending a room deletes its shared data, including locations, routes, rounds, SOS records, AI sessions, music state, and verified memberships.
- **ROOM-09 (Adopted default):** Version 1 has no host transfer. If the host leaves or disconnects, the room continues; timed rounds still close, and host-only actions stay unavailable until the host returns. The UI shows that the host is offline. Only End Room ends the room.
- **ROOM-10 (Adopted default):** First-join proximity validation requires host and entrant location fixes no older than 30 seconds, each with reported accuracy of 50 metres or better, and a distance of at most 100 metres between the reported coordinates. Otherwise the entrant receives a retry state. Both thresholds are configurable constants.
- **ROOM-11 (Adopted default):** Users sign in with Google Sign-In through Firebase Authentication before any room or Co-Pilot action. A stable user ID is required for verification and vote deduplication.
- **ROOM-12 (Adopted default):** A member who leaves a room has Left participation status. Until they rejoin, they cannot read the room's live locations, route, rounds, or SOS records. Rejoining uses their verified membership and needs no proximity check or approval.

### 6.3 Live locations

- **LOC-01:** Share member coordinates and heading with other members of the same room.
- **LOC-02:** Target location updates approximately every 3-5 seconds under supported connected conditions.
- **LOC-03:** Display member positions on the shared map so the group can identify separation or delay.

### 6.4 Proposals and voting

- **VOTE-01:** Let any member propose a destination or stop change. Record a member-proposer's acceptance as that person's one vote. Do not apply a proposal immediately.
- **VOTE-02:** Freeze eligible member IDs when the round opens. Drivers and passengers receive equal voting rights, one counted vote per eligible person.
- **VOTE-03:** Preserve eligibility and submitted votes after departure or connection loss. An eligible returning member may vote before closure; reconnection must not create a duplicate vote. **Adopted default:** a submitted vote cannot be changed; the first accepted vote is final.
- **VOTE-04:** Exclude members outside the frozen list from that round, even if they join or reconnect while it is open. They may participate in the next round.
- **VOTE-05:** Give every round a finite deadline, defaulting to 30 seconds. Support selecting another duration before opening the round through voice and on-screen controls. **Adopted default:** the proposer selects the mode (Timed or Free Control) and a duration from 15 to 120 seconds before opening.
- **VOTE-06:** Support timed closure and Free Control. In Free Control, only the host may close early using DONE VOTE or End Voting. The configured deadline still closes the round if the host does nothing.
- **VOTE-07:** At closure, compare valid Accept and Reject totals. Accept greater than Reject approves; Reject greater than Accept rejects. Abstentions and missing responses add to neither total. No minimum turnout or absolute-majority quota has been specified.
- **VOTE-08:** A tied or otherwise inconclusive result allows the host to approve the proposed change or retain the route. Until a decision is applied, retain the current route.
- **VOTE-09:** An approved proposal updates the shared destination/stops, route, and ETA. An ordinary rejection leaves the current route unchanged. A clearly rejected proposal is not eligible for inconclusive-result override.

- **VOTE-10 (Adopted default):** The host sets the room's first destination and stops directly, without a vote. All later changes use proposals.
- **VOTE-11 (Adopted default):** Each room has at most one active round. A round counts as active while Open or Awaiting Host. A new proposal during an active round receives a busy response that identifies the current round.
- **VOTE-12 (Adopted default):** A round Awaiting Host expires after 2 minutes without a host decision. Its outcome is recorded as Kept: the current route is retained, and the room can accept new proposals.
- **VOTE-13 (Adopted default):** An approved decision moves to Applying. A successful route calculation publishes a new route version and marks the decision Applied. A calculation failure marks it Apply Failed: the previous route stays active, the backend retries automatically, and the host may trigger a manual retry. A retry reuses the approved decision and never opens a new vote.

Example: eight eligible voters, three Accept, two Reject, and three non-responses means approval. The fixed voter list does not imply a requirement to obtain five acceptance votes.

### 6.5 Co-Pilot

- **CP-01:** Start Co-Pilot from Solo Mode as a separate session intended for two people in the same vehicle.
- **CP-02:** Grant access through the session QR code. At most one co-pilot may hold the passenger slot. Hide the QR code or reject further joining while occupied.
- **CP-03:** Show the driver and co-pilot the same active navigation map, route, and destination.
- **CP-04:** Let the co-pilot propose destination or stop changes. Apply them only after the driver taps Approve; otherwise retain the current navigation.
- **CP-05:** Let the co-pilot leave voluntarily and the driver remove them or end the session at any time. End their access on departure, removal, or session termination.
- **CP-06:** Require scanning the QR again for every new connection after departure or removal. Remembered convoy membership is not an alternative authorization method.
- **CP-07 (Adopted default):** Each QR encodes a single-use join token that the backend validates and claims atomically. A new token is issued whenever the slot becomes free. All tokens become invalid when the session ends. A screenshot of a used token cannot claim the slot.
- **CP-08 (Adopted default):** A temporary network interruption does not release the slot. Explicit leave, driver removal, or session end releases it.

### 6.6 AI destination assistant

- **AI-01:** Integrate the intended ILMU service, referred to by the owner as ILMU Code. Confirm runtime API access, model, and speech entitlements during integration.
- **AI-02:** Ask what category of place the group wants before recommending a destination. Then collect relevant preferences such as food type, budget, and preferred area.
- **AI-03:** Display a recommended place's name and description and provide spoken output. Share the recommendation and the AI conversation with participating members.
- **AI-04:** Support voice, buttons, and text. Map Yes, let's go to acceptance and Suggest another place to rejection of that recommendation.
- **AI-05:** Submit each recommendation through the ordinary route-voting process exactly once. Reuse eligibility, deadlines, results, and host fallback. Do not introduce a second approval vote.
- **AI-06:** After rejection, gather further preferences or alternatives from members, recommend another place, and start a new round. After approval, update the convoy destination and route.
- **AI-07 (Adopted default):** An AI-sourced proposal records no automatic vote for anyone, including the member who started the AI session. Every eligible member votes normally.
- **AI-08 (Adopted default):** Shared AI speech does not depend on Walkie-Talkie. The recommendation text is distributed through room state. The backend generates speech audio once per AI message, and each device plays it unless that member has muted AI audio.
- **AI-09:** Resolve every recommendation to a real place through the places provider before it becomes a proposal. Do not invent addresses, opening hours, prices, or availability. If information cannot be verified, state that uncertainty and offer another suggestion or manual search.

### 6.7 Spotify playlist and music

- **MUSIC-01:** Let the host manage the shared playlist and group playback through the host's Spotify account.
- **MUSIC-02:** Only the host may add, remove, reorder, play, pause, skip, or change tracks in the shared experience.
- **MUSIC-03:** Let members choose whether to listen on their phones, mute group music, or use their own playlist. Exact playback synchronization is not required.
- **MUSIC-04:** Members may request a song change through group voice when available; only the host may apply it. A human request is not permission for a member or AI to control Spotify directly.
- **MUSIC-05:** Treat cross-phone listening as an integration-gated requirement. Do not declare it implemented merely because track metadata or the host's player controls are displayed. See Section 10.
- **MUSIC-06 (Adopted default; requires product acceptance after the Spotify spike):** Members listen by opening the shared playlist in their own Spotify app with their own account. The host's current track and playback state are shown to members as metadata. This is a fallback relative to the MUSIC-03 intent of host-controlled listening.

### 6.8 Walkie-Talkie and mute controls

- **VOICE-01:** Implement Walkie-Talkie, if included, as a group call without push-to-talk. Members join, speak while unmuted, and see speaking indicators.
- **VOICE-02:** Allow individual mute/unmute when host restrictions are inactive. Let the host disable the feature or activate Mute All.
- **VOICE-03:** While Mute All is active, prevent member self-unmute. Only the host can restore access, except for the temporary voting/AI-session permission below. Members should request access when their vehicle is safely stopped.
- **VOICE-04:** During voting or AI suggestion sessions, temporarily permit all members to speak. Preserve their choice to remain muted; do not automatically open microphones. Restore previous settings after the applicable session ends.
- **VOICE-05:** Keep Walkie-Talkie optional after core features. Its absence must not prevent button/text voting or text AI interaction. Shared AI speech remains a separate core integration requirement.

### 6.9 Emergency SOS

- **SOS-01:** Allow a room member to activate an SOS containing sender identity, emergency type, location, and active status.
- **SOS-02:** Give the alert priority over ordinary in-app popups. Support Seen, I Will Help, and Navigate to Member. Show member responses to the group.
- **SOS-03:** Start navigation to the sender only when a member selects it. A response or navigation action does not resolve the SOS.
- **SOS-04:** Let members dismiss the alert screen while retaining the SOS marker and active room status.
- **SOS-05:** Let the sender choose Problem Resolved or Cancel SOS. Let the host end it if the sender cannot use their phone, with extra confirmation. Reject resolution attempts by other members.
- **SOS-06:** Distribute the final status to the room. Do not end SOS automatically because time passes or the sender disconnects.
- **SOS-07:** Support notifications when the app is backgrounded or not open. Tapping a notification opens the relevant SOS details. Validate delivery under actual connection and phone-setting conditions.
- **SOS-08 (Adopted default):** Multiple incidents may be active at once, each tracked separately. Each member receives one notification attempt per incident; there are no automatic repeat alerts in version 1.
- **SOS-09 (Adopted default):** An incident stores the sender's location at activation. While it is active, the map shows the sender's live position from room location sharing.
- **SOS-10 (Adopted default):** If the sender leaves the room, the incident remains active and visible. The host can end it with extra confirmation.

### 6.10 Non-voice interaction

- **UX-01:** Provide on-screen voting buttons and readable outcomes, AI text interaction, voting-duration controls, host End Voting, and clearly labelled SOS controls.
- **UX-02:** Core tasks must remain usable when microphone access is declined, audio cannot be heard, or a user chooses to stay muted.
- **UX-03:** Co-Pilot route approval remains an explicit driver tap, even if other parts of the app support voice commands.
- **UX-04:** Driver-facing and host actions (Approve, Reject, End Voting, host fallback, music controls) use large single-tap controls and require no text entry. Hosts and drivers are often the same person and may be driving.

## 7. Flow: end-to-end user journeys

### 7.1 Choose a mode

```mermaid
flowchart TD
    Home[Open JalanTerus] --> Mode{Choose mode}
    Mode --> Solo[Solo navigation]
    Mode --> Convoy[Create or join convoy room]
    Solo --> QR[Optionally invite one co-pilot by QR]
    QR --> Driver[Driver approves proposed changes]
    Convoy --> Shared[View shared route and member locations]
    Shared --> Proposal[Propose a stop or request AI suggestions]
    Proposal --> Vote[One timed voting round]
    Vote --> Result{Result}
    Result -->|Accept wins| Update[Update shared route]
    Result -->|Reject wins| Keep[Keep current route]
    Result -->|Inconclusive| Host[Host chooses approve or keep]
```

### 7.2 Assemble and start a convoy

1. The host creates a room at the meeting point and chooses entry settings.
2. Participants discover it nearby, enter its code, or open its link.
3. For a first-time entrant, the backend validates proximity to the host using fresh, accurate fixes (ROOM-10).
4. If approval is required, the host accepts the request individually or through Accept All.
5. Membership becomes verified for that room. The member appears on the shared map.
6. The host sets the initial destination and stops directly (VOTE-10), and the group starts following the convoy route.
7. Members continue sharing locations as the group moves beyond the meeting point.

Later changes use the agreed proposal process.

### 7.3 Propose, vote, and apply a change

1. Any member selects a place and submits a proposal.
2. The app records that member's acceptance and opens a round with a frozen voter list and deadline.
3. Members review the proposal and vote through buttons, text, or supported voice input.
4. Disconnecting does not invalidate an existing vote. Eligible members may return and vote while time remains.
5. Voting closes at the deadline, or through the host's early-close action in Free Control.
6. The winning option determines approval or rejection. An inconclusive result goes to host fallback.
7. Once an approved route is successfully prepared, it becomes the current shared route for the room.
8. All members see the result. A route-calculation failure must not make devices disagree about the active route.

### 7.4 Use the AI to decide where to go

1. A member opens the AI assistant through voice or text.
2. The AI asks the destination category before collecting detailed preferences.
3. It recommends a specific place and explains it through text and speech.
4. The recommendation enters one normal route vote.
5. Acceptance updates the destination; rejection returns the conversation to preference gathering and a new recommendation.
6. If group voice is available, speaking restrictions are temporarily relaxed without opening microphones automatically.
7. On session completion, previous mute settings return.

### 7.5 Navigate with a co-pilot

1. The driver starts Solo Mode and opens Co-Pilot sharing.
2. One passenger scans the QR and occupies the co-pilot slot.
3. The passenger searches for a destination or stop and sends a proposed change.
4. The driver reviews it and taps Approve for it to take effect.
5. Either the co-pilot leaves or the driver removes them/ends the session.
6. Any later connection requires another QR scan.

### 7.6 Recover after separation or connection loss

1. A separated member opens recovery options.
2. They choose to return to the convoy route or navigate independently to the convoy destination.
3. Only that member's navigation changes.
4. If the device was disconnected, reconnection restores room state without another proximity check or approval.
5. An active vote remains available only if the member was on its original voter list and its deadline has not passed.

### 7.7 Coordinate an SOS

1. A member sends SOS with an emergency type and location.
2. The room receives the active emergency and notification attempts are made for other members.
3. Members acknowledge it, offer help, or optionally navigate to the sender.
4. Dismissing the alert leaves the incident active and visible on the map.
5. The sender resolves/cancels it, or the host ends it with extra confirmation.
6. Everyone receives the final status.

## 8. State and consistency model

This section proposes a logical implementation model. State names are illustrative and are not a required database schema.

| Entity | Suggested states | Authority and transition rules |
| --- | --- | --- |
| Room | Active, Ended | Host ends the room, or it ends after 24 hours of inactivity. Ended deletes shared data (ROOM-08). |
| Membership | Unverified, Pending Approval, Verified | First verification enforces entry rules. Verified membership is separate from current presence. |
| Participation | Active, Left | Leaving sets Left and removes read access to live room data; rejoining sets Active without proximity or approval (ROOM-12). |
| Presence | Connected, Disconnected | Presence changes do not erase verified membership, participation, or a round's voter eligibility. |
| Round | Open, Approved, Rejected, Awaiting Host, Kept | The round closes once. A tie goes to Awaiting Host, which ends as Approved (host approves) or Kept (host keeps, or 2-minute expiry). Open and Awaiting Host block new proposals. |
| Route application | Applying, Applied, Apply Failed | Starts only from Approved. Apply Failed keeps the previous route version and can be retried without a new vote. |
| Co-Pilot session | Open Slot, Occupied, Ended | Slot assignment is exclusive. Each free slot has one valid join token. The driver can end access; later joining requires a new QR scan. |
| SOS | Active, Resolved, Cancelled | Only sender/host may end Active. Seen/help responses are separate records, not resolution states. |

```mermaid
stateDiagram-v2
    [*] --> Open: startVote
    Open --> Approved: Accept > Reject
    Open --> Rejected: Reject > Accept
    Open --> AwaitingHost: tie or inconclusive
    AwaitingHost --> Approved: host approves
    AwaitingHost --> Kept: host keeps or 2 min expiry
    Approved --> Applying
    Applying --> Applied: route calculated
    Applying --> ApplyFailed: calculation fails
    ApplyFailed --> Applying: retry
    Rejected --> [*]
    Kept --> [*]
    Applied --> [*]
```

### Proposed engineering rules

- Enforce permissions and finalization through trusted backend logic, not a client's claimed role or vote totals.
- Use one authoritative deadline and reject late votes. Changing a device clock must not extend a round. Any backend command or scheduled task that sees a round past its deadline may finalize it; finalization is idempotent.
- Key votes by round and member ID so reconnect/retry operations cannot add duplicate votes.
- Version shared routes and publish an approved route once. Older or concurrent writes must not overwrite a newer route.
- Keep the last valid shared route until a replacement is ready. Surface a calculation failure and retry without pretending a failed route has applied.
- Allow one active round per room (VOTE-11). Concurrent proposals receive a clear busy response.
- Restore mute restrictions only after all applicable overlapping voting/AI sessions have ended; do not restore them in the middle of another active session.
- Retain the previous valid shared state during a client disconnect and reconcile with current backend state on return.

## 9. Data requirements

This conceptual model defines what must be represented without committing to exact collection paths or field names.

| Entity | Minimum information | Important boundary |
| --- | --- | --- |
| User identity | Stable user ID and display identity | Google Sign-In through Firebase Authentication (ROOM-11). A stable identity is needed for verification and vote deduplication. |
| Device push token | User ID, FCM registration token(s) | Owned by the user; used only for SOS and room notifications. |
| Room | Room ID/code, host ID, entry/link settings, status, created time, last activity time, current route reference | Only authorized room users access shared trip data. |
| Room discovery index | Room ID, geohash, host location at index time | Backend-only. Never readable by clients (ROOM-07). |
| Join request | Room ID, user ID, request time, entrant location used for validation | Visible to the host and the requester only. |
| Verified membership | Room ID, user ID, verification state | Store separately from online presence; leaving must not erase verification automatically. |
| Participation | Room ID, user ID, Active/Left | Controls read access to live room data (ROOM-12). |
| Location/presence | User ID, room ID, coordinates, heading, observation time, accuracy/presence information | Timestamp distinguishes a live position from a last-known position. |
| Shared route | Route ID/version, destination, ordered stops, route representation, ETA | Separate canonical convoy state from individual navigation state. |
| Proposal and round | Proposal ID, proposer/source (member or AI session), proposed change, frozen voter IDs, mode, duration, deadline, status, outcome, application status | Once opened, preserve the electorate and decision rule. |
| Vote | Round ID, member ID, choice, accepted submission time | At most one counted vote for that member in that round. |
| Host fallback | Round ID, host decision, decision time | Only allowed for an inconclusive result. |
| Co-Pilot session | Session ID, driver ID, one co-pilot ID, access state, current join token, driver's active route | Session authorization is independent from room membership. The join token is backend-only. |
| AI session | Preference context, conversation messages, grounded recommendation with place ID, speech audio reference per message | Model output does not grant route-writing permission. Speech audio is deleted with the room. |
| Music state | Playlist reference, host controller, current track/playback metadata | Never expose the host's account credentials to room members. |
| Voice state | Individual mute choices, host restrictions, temporary session permissions | Permission to speak and actual microphone activation are separate. |
| SOS and responses | Incident ID, sender, type, location, status, response records, resolution actor/time | Responses do not clear Active; dismissal is local UI state. |

**Adopted default retention:** keep only each member's latest location, not a history. Delete all room data, including AI conversation text and speech audio, when the room ends (ROOM-08). Do not record Walkie-Talkie audio. Retention for general analytics and identity recovery still require decisions before public release.

## 10. Integrations and feasibility gates

The owner's sequence diagram identifies Android, Firebase Authentication/Realtime Database, Google Maps/Places/Routes, a voice SDK, and Spotify. These are candidate implementation components rather than proof that every requirement is supported by one SDK.

Official references below were checked on **2 December 2026**. Confirm current entitlements, SDK availability, account configuration, quotas, and costs during implementation.

| Dependency | Intended responsibility | Validation gate |
| --- | --- | --- |
| Android navigation/location | Maps, route guidance, position, heading, background operation | Demonstrate navigation on target devices, transport modes, and regions. A route token is computed from one origin; members elsewhere are rerouted onto it. Measure how closely devices follow the canonical route and confirm NAV-05 is acceptable. Test device power-management behaviour on common Malaysian OEM phones (for example Xiaomi, Oppo, Vivo). |
| Google navigation and place services | Place search, route calculation, ETA, and navigation | Choose the actual navigation stack. Google's Navigation SDK includes the map layer and cannot be included alongside the separate Maps SDK in the same app. Do not treat a drawn route line as completed navigation. [Navigation SDK overview](https://developers.google.com/maps/documentation/navigation/android-sdk/overview) | 
| Firebase Auth/Realtime Database plus trusted application logic | Identity, room state, membership, location updates, rounds, and incident state | Verify room access controls, atomic co-pilot assignment, vote deduplication, and one-time route application. Use an explicit push-delivery component for notifications. |
| Firebase Cloud Messaging | Notify members about SOS while the app is not foregrounded | Firebase documents different foreground/background handling and possible missing delivery. Validate deep links, device settings, and recovery sync; an RTDB update alone is not a complete notification design. [Android message reception](https://firebase.google.com/docs/cloud-messaging/android/receive-messages) |
| ILMU runtime API | Preference conversation, recommendations, speech input/output | The published documentation provides separate text, speech-to-text, and text-to-speech surfaces. Validate the actual account, model, languages (English and Malay targeted), audio formats, latency, and permissions; the owner's label ILMU Code (a coding product) does not by itself grant runtime API access. [Overview](https://docs.ilmu.ai/docs/getting-started/overview), [speech to text](https://docs.ilmu.ai/docs/api/speech-to-text), [text to speech](https://docs.ilmu.ai/docs/api/text-to-speech) |
| Voice/RTC provider | Optional group call, participant presence, speaking status, mute enforcement | Demonstrate host restrictions, voluntary microphone activation, and restoration after voting/AI sessions. Provider selection remains open. |
| Spotify | Host playlist management and playback; member listening choices | Spotify's transfer endpoint requires Premium and supports one target device per request. Its playback documentation also identifies platform restrictions. This does not establish host-account broadcasting to every member. Validate a supported account/device design before promising cross-phone listening. [Transfer playback](https://developer.spotify.com/documentation/web-api/reference/transfer-a-users-playback), [playback controls](https://developer.spotify.com/documentation/web-api/reference/start-a-users-playback) |

### Spotify implementation boundary

The confirmed user experience remains in scope: a host-controlled playlist with individual listening choice. A supported delivery method has not yet been demonstrated. MUSIC-06 adopts the member's-own-Spotify-app fallback as the working design; it still requires product acceptance after the Spotify spike.

Do not distribute the host's credentials or relay captured Spotify audio through the group voice channel. This PRD makes no promise of synchronized playback, shared-account multi-device streaming, or automatic Spotify control from AI speech. Verify the integration against Spotify's current documentation before implementation.

### AI grounding boundary

Promoted to requirement AI-09: every recommendation is resolved to a real place through the places provider before it becomes a proposal.

## 11. Quality, privacy, and reliability

The rules in Section 5 are confirmed product behaviour. The operational requirements below are proposed release-quality requirements unless already covered by a functional requirement.

| Area | Requirement or target |
| --- | --- |
| Location freshness | Preserve the approximately 3-5-second update target under supported conditions. Show last-updated/stale state when updates stop; measure battery and network impact before setting a wider guarantee. |
| Consistency | All devices eventually show the same canonical route version, vote outcome, and SOS status after reconnection. Never show an unconfirmed local write as a final shared decision. |
| Integrity | Zero duplicate counted votes, unauthorized route applications, unauthorized SOS resolutions, or simultaneous co-pilots in acceptance tests. |
| Permissions | Request location, microphone, camera, and notifications at the relevant task. Explain denied permissions and preserve usable alternatives where possible. A missing first-join location cannot silently bypass proximity validation. |
| Privacy | Limit precise trip location and SOS details to authorized participants. Retain verification separately from live location sharing. Post-departure access follows ROOM-12 and retention follows Section 9. |
| Credential handling | Keep privileged service credentials out of distributed clients and shared room records; constrain mobile API credentials appropriately. Protect Spotify authorization separately from room membership. |
| Audio choice | Never activate microphones automatically. Mute restoration must preserve user choices. Keep text/buttons available throughout an audio failure. |
| Accessibility | Use readable labels, visible countdowns, and states that do not depend on colour or sound alone. Test basic screen-reader navigation for core tasks. |
| Failure isolation | AI, Spotify, and optional group-call failures must not prevent reading the current map, using available navigation, or accessing SOS controls. |
| SOS delivery | Attempt notification delivery and restore incident state on app return. Do not claim delivery or acknowledgement without evidence. Record foreground/background/device-state test results. |
| Location trust | Proximity is checked against client-reported coordinates, so a GPS-spoofing app can defeat the 100-metre rule. Reject fixes Android marks as mock locations; optionally add device-integrity attestation. Document that the rule is enforced against honest clients only. |
| Driver safety | Driver and host controls follow UX-04. No core flow requires the driver to type. |
| Device power management | Location foreground service and SOS notifications must be tested on OEM battery managers common in Malaysia; guide users to exempt the app where needed. |
| Hosting region | Host the database and backend in Southeast Asia (asia-southeast1) to reduce latency for Malaysian users. |

### 11.1 Working design-sizing assumptions (Adopted default)

These numbers exist so the architecture can be sized. They are not product commitments and must be replaced with measured prototype values.

| Dimension | Working assumption |
| --- | --- |
| Members per room | Up to 20 |
| Concurrent Active rooms (pilot) | Up to 50 |
| Trip duration | Up to 12 hours |
| Location update interval | About 4 seconds per member while a trip is active (about 300 location writes per minute for a full room) |
| Concurrent active rounds per room | 1 |
| Concurrent SOS incidents per room | Unbounded by rule; design for at least 3 |

Numerical targets for route-update latency, reconnect recovery, room capacity, supported trip duration, and battery consumption must be set after a measured prototype. They are not invented commitments in this PRD.

## 12. Success metrics

These are proposed measures. No user-research baseline or numerical business target has been supplied.

| Metric | Definition | Why it matters |
| --- | --- | --- |
| Room entry success | Successful eligible first joins divided by eligible first-join attempts; record rejection reasons separately. | Tests proximity and approval usability. |
| Reconnection success | Verified reconnects that restore correct room state without new approval divided by verified reconnect attempts. | Tests the promised return-to-room experience. |
| Join and recovery time | Median and upper-percentile time from a valid request/reconnect to a usable shared map. | Finds coordination delays. |
| Route update latency | Time from approved decision to visible applied route on connected members' devices. | Measures shared-state responsiveness. |
| Voting integrity | Duplicate counts, late votes accepted, and votes accepted from outside the frozen electorate. | Detects broken decision rules; acceptance target is zero violations. |
| AI decision usefulness | Recommendation approval rate and rounds required to select a destination. | Tests whether AI helps the group decide. |
| Co-Pilot completion | QR connection and driver-approved-change task success. | Tests multi-phone navigation assistance. |
| SOS drill completion | Successful send, notification/open, response, and authorized resolution in controlled tests. | Tests the full assistance workflow without claiming real-world delivery guarantees. |
| Non-voice completion | Success rate for core tasks with microphone/audio unused. | Confirms that voice is optional. |

**Proposed instrumentation:** Record aggregate event timings, outcomes, and error categories using IDs such as room_join_result, vote_closed, route_applied, copilot_access_ended, and sos_resolved. Do not put precise coordinates, raw voice, or conversation transcripts into general analytics by default.

## 13. Failure and recovery behaviour

These are proposed implementation defaults to review alongside Section 16.

| Condition | Expected handling |
| --- | --- |
| First-time entrant or host has missing/stale location | Explain that proximity cannot be verified; retry when valid location is available. Do not bypass the 100-metre rule. Accuracy and freshness thresholds require a decision. |
| Verified member reconnects far from the host | Restore that room without proximity or renewed approval, then load current route, incidents, and active voting eligibility. |
| A vote arrives after the deadline | Reject it clearly and show the closed result; do not silently queue it for a later round. |
| A voter leaves after submitting | Keep the vote valid and the voter on the frozen list. |
| Host disconnects during a timed round | Deadline and tally still operate. If the result needs host fallback, retain the current route until the host decides or the 2-minute Awaiting Host expiry records Kept (VOTE-12). |
| Approved route calculation fails | Keep the last valid route visible, show that the new route has not applied, and offer retry. Avoid duplicate approval rounds merely because a provider call failed. |
| Two passengers scan the Co-Pilot QR together | Assign the single slot once; the other request receives an occupied response. |
| Removed co-pilot sends an old command | Reject it; scanning the QR for a new authorized connection is required. |
| AI service or speech recognition fails | Preserve text/buttons, explain the failure, and offer retry or manual destination search. Never fabricate a successful recommendation. |
| Spotify is unavailable or authorization fails | Explain music unavailability while keeping navigation, voting, and SOS usable. Do not show successful playback without provider confirmation. |
| SOS popup is dismissed or a duplicate notification arrives | Preserve one incident's active state; dismissal is local. Opening a notification loads the incident's current status, including resolution if it has already ended. |
| A second voting/AI session overlaps a mute exception | Restore restrictions only when the relevant temporary permissions are no longer needed. Never force a microphone on. |
| A member proposes while a round is Open or Awaiting Host | Return a busy response naming the current round (VOTE-11). |
| Host never decides an inconclusive round | After 2 minutes record Kept, retain the route, and unblock proposals (VOTE-12). |
| Host leaves or goes offline | Room continues; show host offline; host-only actions unavailable (ROOM-09). |
| Entrant's location is a mock location | Treat as invalid for proximity validation and show the retry state. |
| Room inactive for 24 hours | End the room and delete its shared data (ROOM-08). Members opening it see that it has ended. |
| A used or expired Co-Pilot QR is scanned | Reject with a clear message; the driver shows a fresh QR if the slot is free (CP-07). |

## 14. Acceptance and validation plan

Use multiple authenticated devices or equivalent integration clients for shared-state tests. A single-screen demo cannot establish cross-device correctness. Test scripts should reference the requirement IDs below.

| Test | Scenario and required result | Coverage |
| --- | --- | --- |
| AT-01 | A solo user selects a destination and stop and can navigate without a room or co-pilot. | NAV-01 |
| AT-02 | With valid location data, first-time entry at 99 metres succeeds subject to approval, at 100 metres remains eligible, and at 101 metres is denied. Repeat for discovery, code, and link. Exact boundaries are verified by backend tests with fixed coordinates; real GPS verifies approximate behaviour only. | ROOM-01, ROOM-02 |
| AT-03 | Approval Required holds entry pending; individual acceptance and Accept All admit the intended requests. Anyone with the Link still rejects a distant first-time entrant. Disabled links reject new link entry. | ROOM-03, ROOM-04 |
| AT-04 | A verified member leaves and rejoins the same room more than 100 metres away without renewed approval; that verification does not authorize entry into a different room. | ROOM-05, ROOM-06 |
| AT-05 | Moving devices show member positions and headings, with the approximate 3-5-second target measured under the chosen test conditions. | LOC-01, LOC-02, LOC-03 |
| AT-06 | An ordinary member proposes a stop; their acceptance is counted once and the route remains unchanged while the round is open. | VOTE-01 |
| AT-07 | Eight eligible members yield three Accept, two Reject, three absent: approve. Two Accept and three Reject: reject and keep the current route. | VOTE-02, VOTE-07, VOTE-09 |
| AT-08 | An eligible voter disconnects after voting, reconnects, and resubmits; only one vote counts and the original electorate is unchanged. | VOTE-02, VOTE-03 |
| AT-09 | An eligible member returns while a round is open and can vote. A newcomer outside the frozen list cannot vote until the next round. | VOTE-03, VOTE-04 |
| AT-10 | Default voting closes after 30 seconds. A custom duration within 15-120 seconds is retained for the round; values outside the bounds are rejected. Free Control also expires without DONE VOTE. Test with clients disconnected and a changed client clock. | VOTE-05, VOTE-06 |
| AT-11 | Only the host can close Free Control early through voice or its button. A member's identical command is rejected. | VOTE-06, UX-01 |
| AT-12 | A tied/inconclusive result lets the host approve or keep the route. A clear Reject win is not turned into host fallback. | VOTE-08, VOTE-09 |
| AT-13 | An approved update appears once across devices; an individual recovery route or SOS navigation does not overwrite it. | NAV-02, NAV-03, NAV-04, VOTE-09 |
| AT-14 | Exactly one of two concurrent QR joins receives the Co-Pilot slot. Both connected devices show the same navigation. | CP-01, CP-02, CP-03 |
| AT-15 | A co-pilot proposal does not change the route until the driver taps Approve. Other roles cannot substitute for that tap. | CP-04, UX-03 |
| AT-16 | Voluntary exit, driver removal, and session termination revoke access. A former co-pilot must scan again; remembered room membership does not reconnect them. | CP-05, CP-06 |
| AT-17 | AI asks category before detailed preferences, recommends a real routable place, and shares readable and spoken information. Verify actual provider integration. | AI-01, AI-02, AI-03 |
| AT-18 | Accepting an AI recommendation needs one round and updates the destination. Rejecting gathers more preferences and produces a new recommendation/round. | AI-04, AI-05, AI-06 |
| AT-19 | Only the host edits the playlist or applies play/pause/skip/track changes. Members' local listening choices do not take over shared control. Demonstrate listening using the validated provider design. | MUSIC-01, MUSIC-02, MUSIC-03, MUSIC-05 |
| AT-20 | A member can request music through available group voice, but the request itself does not change playback. | MUSIC-04 |
| AT-21 | If Walkie-Talkie ships, members talk without holding a button, see speaking state, and use mute controls. Host Mute All blocks self-unmute; host disable is enforced. | VOICE-01, VOICE-02, VOICE-03 |
| AT-22 | Voting/AI temporarily permits speaking without opening microphones. Previous settings return afterward, including overlapping-session cases. | VOICE-04 |
| AT-23 | A member sends SOS with identity/type/location. Others see it, acknowledge or offer help, and optionally navigate. Responses remain visible and do not end it. | SOS-01, SOS-02, SOS-03 |
| AT-24 | Dismissing SOS, waiting, or disconnecting the sender does not clear Active. The sender resolves/cancels; host resolution requires confirmation; another member's attempt fails. Final status reaches the room. | SOS-04, SOS-05, SOS-06 |
| AT-25 | SOS is exercised in foreground, background, screen-locked, normally closed, offline, and notification-denied states. A delivered notification opens the correct current incident; failures are recorded accurately. | SOS-07 |
| AT-26 | Complete voting, AI text interaction, duration selection, host closure, and SOS actions without microphone/audio. An absent optional group call does not block these paths. | UX-01, UX-02, VOICE-05 |
| AT-27 | Direct unauthorized requests cannot edit another member's vote/location, impersonate a host, apply a route, resolve someone else's SOS, or use removed Co-Pilot access. Any direct client write to a vote is rejected, because votes are written only by the backend. | Section 5 permissions; Section 11 integrity |
| AT-28 | Nearby discovery returns only Active rooms within about 200 metres, with no coordinates. A direct client read of the discovery index is denied. | ROOM-07 |
| AT-29 | End Room and 24-hour inactivity both end the room and delete its shared data; former members cannot read it. | ROOM-08 |
| AT-30 | With the host offline, the room continues, timed rounds close, and host-only actions are unavailable. | ROOM-09 |
| AT-31 | A host or entrant fix older than 30 seconds, less accurate than 50 metres, or marked as mock yields a retry state and no entry. | ROOM-10 |
| AT-32 | Room actions require sign-in; the same Google account keeps its UID and verified memberships after reinstall. | ROOM-11 |
| AT-33 | A member who leaves loses read access to live room data and regains it on rejoin without proximity or approval. | ROOM-12 |
| AT-34 | The host sets the initial route without a vote. A proposal during an Open or Awaiting Host round gets a busy response. An Awaiting Host round becomes Kept after 2 minutes. A second vote from the same member is rejected. | VOTE-03, VOTE-10, VOTE-11, VOTE-12 |
| AT-35 | A forced route-calculation failure keeps the previous route version, shows Apply Failed, and a retry applies the route exactly once without a new vote. | VOTE-13 |
| AT-36 | After a claim, a screenshot of the used QR fails. A network drop keeps the slot. After leave, a fresh token is issued. | CP-07, CP-08 |
| AT-37 | An AI proposal records no automatic vote. With Walkie-Talkie absent, members hear the recommendation through device playback of backend speech. The recommendation carries a real place ID. | AI-07, AI-08, AI-09 |
| AT-38 | A member listens through their own Spotify app while the host's track metadata is visible; product acceptance of this fallback is recorded. | MUSIC-06 |
| AT-39 | Two simultaneous SOS incidents are tracked separately; the sender's live position is shown; the sender leaving keeps the incident active and the host can end it. | SOS-08, SOS-09, SOS-10 |
| AT-40 | Driver and host core actions complete with single taps and no text entry. Members' routes navigate to the canonical destination and stops; deviations are recorded. | UX-04, NAV-05 |

### Validation layers

- Business-rule tests: electorate, tally, deadlines, host fallback, and role checks.
- Integration tests: concurrent joins, route publication, retry deduplication, reconnection, and notification deep links.
- Device tests: location freshness, background operation, microphone/notification denial, QR scanning, and battery behaviour.
- Usability sessions: a host, drivers/riders, and passengers complete the journeys using both voice and non-voice controls.

## 15. Recommended delivery sequence

This sequence is proposed and contains no unverified delivery-date commitment. Validate costly dependencies early even when their full feature is built later.

| Milestone | Deliverable | Exit evidence |
| --- | --- | --- |
| M0: Feasibility spikes | Spikes S1-S5 defined in [Stack.md](Stack.md) Section 13: navigation and route tokens on two devices, ILMU text/speech, Spotify listening design, FCM background delivery, and Cloud Tasks finalizer timing. | Each spike's pass/fail result recorded, with its fallback applied where it failed. |
| M1: Navigation and convoy foundation | Sign-in, solo navigation, rooms, discovery, access settings, verified rejoin, room lifecycle, live locations, and a host-set initial route. | AT-01 through AT-05, AT-28 through AT-33; no invitation bypass of proximity. |
| M2: Coordinated decisions | Proposals, fixed voter lists, most-votes-wins tally, timed/Free Control closure, host fallback with expiry, and route publication with Apply Failed retry. | AT-06 through AT-13, AT-34, AT-35, including retry and disconnect cases. |
| M3: Assistance and one-vehicle sharing | Co-Pilot lifecycle with single-use QR tokens and persistent SOS with notification testing. | AT-14 through AT-16, AT-23 through AT-25, AT-36, AT-39. |
| M4: AI and music integration | Grounded AI suggestions with text/speech and one vote; Spotify host controls and the adopted member-listening fallback. | AT-17 through AT-20, AT-37, AT-38; actual provider behaviour demonstrated. |
| M5: Optional voice and release hardening | Walkie-Talkie if time permits, host mute exceptions, accessibility, device matrix, and permissions verification. | AT-21, AT-22, AT-26, AT-27, AT-40; all applicable core tests remain passing. |

Mocks are useful during development but must be labelled. Simulated SOS delivery, prerecorded AI answers, track metadata without audio, or a drawn route without navigation are not evidence that the corresponding integration is complete.

## 16. Remaining implementation decisions

The owner has settled the major feature rules. The items below are implementation details; they do not reopen those decisions. Most now have an adopted default so system design can proceed. Anything listed under "Still open" must be resolved before the affected capability is declared complete.

| ID | Topic | Adopted default (changeable) | Still open |
| --- | --- | --- | --- |
| D-01 | Identity and room lifecycle | Google Sign-In (ROOM-11). Host ends room or 24-hour inactivity expiry (ROOM-08). No host transfer in v1 (ROOM-09). | Host-initiated removal of a verified member; identity recovery if a Google account is lost. |
| D-02 | Platform and navigation | Google Navigation SDK; canonical route defined by NAV-05; car and motorcycle modes; Malaysia as first region. | Minimum Android version, set during project setup from the highest minimum among selected SDKs. Acceptance of route deviation after spike S1. |
| D-03 | Entry validation and discovery | 30-second / 50-metre fix thresholds and mock-location rejection (ROOM-10). Backend-only discovery within about 200 metres (ROOM-07). Room code and link valid while the room is Active and links are enabled. | Lookup rate limits for codes and discovery. |
| D-04 | Voting settings | Host sets initial route (VOTE-10). Proposer chooses mode and 15-120-second duration (VOTE-05). No vote editing (VOTE-03). One active round per room (VOTE-11). | None. |
| D-05 | Route publication and host unavailability | Apply Failed with automatic and host retry (VOTE-13). Awaiting Host expires to Kept after 2 minutes (VOTE-12). Apply Failed releases the active-round slot; a later retry is refused as obsolete if the route version has changed since approval. | None. |
| D-06 | Spotify listening | Member's own Spotify app plus host metadata (MUSIC-06). | Product acceptance of the fallback after spike S3. |
| D-07 | ILMU | Backend-only calls; speech generated once per message and played on each device (AI-08); English and Malay targeted. | Model, speech access, language support, and audio formats, confirmed by spike S2. |
| D-08 | Co-Pilot QR | Single-use token reissued per free slot (CP-07); network drop keeps the slot (CP-08). | None. |
| D-09 | SOS | Multiple incidents, one notification attempt each, live sender location, incident survives sender leaving (SOS-08 to SOS-10). | None. |
| D-10 | Retention and capacity | Latest location only; all room data deleted on room end; no voice recording (Section 9). Leavers lose read access (ROOM-12). Working sizing in Section 11.1. | Analytics retention; measured capacity and battery targets. |

## 17. Definition of done

A capability is complete only when its required behaviour, role restrictions, recovery paths, and non-voice controls work together.

- [ ] Every committed requirement has an implemented path and relevant acceptance evidence.
- [ ] All applicable acceptance tests pass on the agreed device and account matrix.
- [ ] Room-specific verification, frozen voting eligibility, and Co-Pilot QR access remain distinct.
- [ ] Route updates and voting finalization remain correct under retries, concurrent requests, departure, and reconnection.
- [ ] SOS dismissal, acknowledgement, and resolution are separate and permission checks are enforced.
- [ ] No microphone opens automatically and prior mute settings restore correctly where voice is included.
- [ ] ILMU, maps/navigation, Spotify, and notifications are demonstrated using real configured services for the capabilities claimed.
- [ ] Unsupported integration cases and delivery limitations are visible and documented.
- [ ] Core tasks work through buttons/text without microphone access.
- [ ] Blocking implementation decisions are resolved; any remaining exclusions have explicit product acceptance.
- [ ] Optional Walkie-Talkie is either validated or clearly listed as excluded from that release.
- [ ] The delivered build, release notes, and this PRD describe the same scope.

### Source and maintenance

This PRD consolidates the owner's JalanTerus feature draft, route/room architecture diagram, subsequent decisions, and the supplied finalized feature specification. External documentation is linked beside the integration claims it supports. No market validation, numerical business baseline, or completed implementation is implied.

Update the document version and affected requirement IDs when product behaviour changes. Keep implementation choices and provider limitations separate from owner-approved functionality.

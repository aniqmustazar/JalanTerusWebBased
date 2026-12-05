# Data and state

**There is no local database in this project, and none is needed.** All shared state lives in Firebase (Realtime Database + private Cloud Storage for transient Walkie clips). If Firebase is unreachable, the app shows an error/offline state — it never silently switches to local storage, IndexedDB, JSON files or a fake repository, and it never queues room actions offline to present them later as confirmed.

## Shared state (Firebase RTDB)

```text
profiles/{uid}                         username, displayName           read: owner · write: backend
usernames/{normalized}                 uid                             backend only
userRooms/{uid}/{roomId}               name, verifiedAt                read: owner · write: backend
users/{uid}/pushTokens/{key}           token, createdAt, standalone    owner read/write
rooms/{roomId}/meta                    name, code, hostUid, entryMode, status, activeRoundId, routeVersion, lastActivityAt
rooms/{roomId}/participants/{uid}      status active|left, role, displayName
rooms/{roomId}/verifiedMembers/{uid}   verifiedAt, via
rooms/{roomId}/joinRequests/{uid}      pending|approved, distanceM, via   (host + own)
rooms/{roomId}/presence/{uid}          connected|disconnected, lastChanged   (owner write while active)
rooms/{roomId}/locations/{uid}         lat, lng, accuracy, heading?, ageMs, ts   (owner write while active; latest only)
rooms/{roomId}/route                   canonical SharedRoute (version, stops, polyline, ETA, steps)
rooms/{roomId}/proposals/{id}, rounds/{id}   rounds include eligibleVoters + votes
rooms/{roomId}/sos/{incidentId}, sosResponses/{incidentId}/{uid}
rooms/{roomId}/voice                   enabled, muteAll, exceptions/{roundId}
rooms/{roomId}/walkie/{clipId}         sender, mimeType, bytes, createdAt, expiresAt (metadata only)
roomCodes/{code}, roomInvites/{token}, discoveryIndex/{roomId}, roomPrivate/{roomId}   backend only
copilotSessions/{id}/meta|route              driver + current co-pilot read · backend write
copilotSessions/{id}/driverFix               driver's device writes own fix (validated) · nobody reads (backend only) · removed on end
copilotSessions/{id}/proposals               legacy (approval flow removed 5 Dec 2026): unread, never applied, deleted on end
copilotSessions/{id}/joinToken, copilotByDriver/{uid}                         backend only
privateSpotify/{uid}                   Spotify tokens                   backend only
rateLimits/*, createRequests/*         bookkeeping                      backend only
```

Storage: `walkie/{roomId}/{clipId}` (deny-all Rules; TTL 5 min; deleted by sweep and at room end).

## Where you will see data after real use

Firebase Console → Realtime Database → Data: `profiles` after onboarding, `rooms/...` after creating a room, `rounds` after a vote, `sos` after an SOS drill. Storage → `walkie/...` for a few minutes after a clip. **Do not seed fake users or demo rooms**; use real accounts.

## Legitimate temporary browser state

| State | Where | Lifetime |
| --- | --- | --- |
| Firebase Auth session | Firebase Auth local persistence (IndexedDB, managed by the SDK) | until sign-out |
| Form inputs, loading/busy flags, countdown display, personal route, guidance step | React memory | page lifetime |
| Unsent Walkie audio chunks | React ref (memory) | discarded on cancel/send |
| SOS confirmation id + activation fix | React memory | the confirmation/send attempt |
| SOS popup dismissals | `sessionStorage` per room/user | tab session |
| Invite token / post-login return path | `sessionStorage` (`jt.invite`, `jt.next`) | until used (cleared on sign-out) |
| Spotify PKCE verifier + state | `sessionStorage` (`jt.spotifyPkce`) | single use, ≤10 min |
| Co-Pilot driver session id | `sessionStorage` | tab session |
| This browser's push token key | `localStorage` (`jt.pushKey`, a hash — not the token) | until sign-out |
| Service worker cache | `_next/static`, `/brand`, `/icons` only | until next SW version |

No Spotify tokens, room data, coordinates, invite/QR tokens or audio are stored in localStorage or the service-worker cache.

# Pahiya

Say how many bags you have, see which scooter, bike, auto or car can take them, and watch your driver come to you on the map.
*Pahiya* (पहिया) is Hindi for wheel.

![A driver on the way to the rider, on a map of Bengaluru](docs/screenshot.png)

> **Rebuilt.** This began in March 2025 as an unfinished clone of a ride-hailing app: asking for a ride failed, drivers were never matched, and the driver's position never reached the rider. It was rebuilt on 31 December 2026 with AI help (Claude), under its own name and on free maps. The first version is still in the git history.

## Try it

**Live demo: https://pahiya-demo.onrender.com** (free hosting, so the first visit can take about a minute to wake up)

Or on your own computer:

```
npm install
npm run build
npm run demo
```

Open http://localhost:3000 and choose rider or driver. No database, account or map key is needed. The other person is **simulated**, trips run faster than real life, and every visitor has private data that is dropped after half an hour without use.

## What it does

- **Rider:** pick two places from a list or on the map, or use your phone's live location, count your small, medium and large bags, compare fares, ask for a ride, follow the car, cancel before the trip starts.
- **Driver:** go online, get offers near you, accept or decline, enter the rider's start code, finish and see your earnings.
- **Vehicles:** scooter, bike, auto, car, and car with a roof carrier for four large suitcases. Not sure of a bag's size? Enter its three sides and the app decides.
- **Fares** are worked out on the server from the road distance and time. Each vehicle has its own space for bags, so the ones that cannot take yours say why.

## How a ride works

```
requested → accepted → ongoing → completed
    └──→ expired (nobody accepts in 60 s)

Either side can end it early at any stage.
```

1. The five nearest free drivers with the right vehicle, within 5 km and seen in the last minute, get the offer. If one declines, the next is asked. Drivers who come near later are asked too.
2. The first to accept gets the ride. Every step is one conditional write in the database, so two drivers cannot take one ride and one driver cannot take two.
3. The driver's position goes over an authenticated socket to that rider only.
4. The trip starts at the pickup, with a 6-digit code only the rider can see. Five tries.
5. It counts as completed only at the destination. Either side can end it early, and it ends by itself if the driver's phone is silent for ten minutes, so nobody gets stuck in a ride.

| Part | Where |
|---|---|
| Matching and the life of a ride | `server/core/rides.js` |
| Database, and the same thing in memory | `server/store/` |
| Simulated people | `server/demo/world.js` |
| API and sockets | `server/app.js` |
| Screens (React, Leaflet) | `web/src/` |

The simulated people call the same functions as real ones, so the demo shows the real matching.

## Run it with real accounts

Copy `.env.example` to `.env`, set `DEMO_MODE=false` and `MONGODB_URI`, then `npm start`. Browsers share a position only over HTTPS or on localhost.

To try it on one computer, open two tabs, one as rider and one as driver, and pick the places near you with "Use map". One computer does not move, so change the driver tab's position under *Sensors* in Chrome's developer tools: first to the pickup, then to the destination.

## Tests

```
npm test
```

They cover matching, races between drivers, the start code, fares, routes, sign-in, sockets and both demos. The store tests also run on a real MongoDB when `TEST_MONGODB_URI` is set, and always on GitHub.

## Limits

- Drivers' identities and vehicles are not checked, and there are no card payments. It is a portfolio project, not a service to run on real roads as it is.
- The driver's phone reports its own position, so a changed app could fake it.
- Live updates assume one server process. More than one needs a Socket.IO adapter.
- A rider's live location is read only after they press the button and only while they plan a trip. The pickup goes to the server, to OSRM and to the drivers who are asked, and is saved with the ride.
- Routes come from the public OSRM server, which allows light use only. Calls are spaced a second apart and cached. When it is busy, the app shows an estimate and says so. Travel times ignore traffic.

## Credits

Maps © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Routes by [OSRM](https://project-osrm.org). Not connected to Uber or any other ride company.

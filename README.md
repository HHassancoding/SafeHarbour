# SafeHarbor

SafeHarbor is an independent prototype for fictional flood relief in England. A reviewer opens a response, an applicant requests support, a field officer verifies the facts and a reviewer issues a simulated payment. Each role can see the part of the record it needs.

## Run locally

Use Node.js 22.13 or newer. In Windows PowerShell, `npm.cmd` also works if the script shim is blocked.

```sh
npm ci
npm run dev
```

Open the address printed in the terminal. To serve the production build, run `npm run build` and then `npm start`. Changes are saved to the current browser. Use a single browser tab for the demo.

## Shareholder walkthrough

1. Start as **Reviewer 01**. Select **York** to show why a Flood Alert cannot open a response. Select **Chiswick** and open it with the default **£10,000** budget.
2. Switch to **Amira Hassan (demo)**, select Chiswick, and apply using fictional details. For example, enter **8 Demo Reach**, **W4 0ZZ**, **Amira Hassan**, and **amira@safeharbor.example**. Choose floodwater in the home and temporary displacement, enter one adult and three children, and confirm that Amira lives at the address. Submit and note the reference. The estimate is **£675**.
3. Switch to **Field Officer 01**, open the site visit and confirm severe damage, the link to the address and displacement. Correct the child count to two and mark the visit verified. The verified award becomes **£600**.
4. Switch to **Reviewer 01**, open the verified application and choose **Approve and pay**. The programme goes from **£10,000 to £9,400** and the simulated wallet from **£0 to £600**. Repeat the payment request to demonstrate that it returns the original payment reference and preserves the balances.
5. Switch back to **Amira Hassan (demo)**, choose **Track my application**, and enter the reference and surname **Hassan**. Confirm receipt. The reviewer dashboard shows **£600 issued** and **£600 confirmed** for the same payment.
6. In Tewkesbury, try **14 Mill Lane, GL20 5ZZ** to demonstrate the duplicate-household block. The review queue also contains Priya Shah’s potential overlap. Use **Reset demo data** before the next walkthrough.

## Demo data and map attribution

All incidents, people, application entries, grant rules, and balances are fictional or simulated. The default map uses [OpenStreetMap tiles](https://www.openstreetmap.org/copyright) with attribution. [Natural Earth](https://www.naturalearthdata.com/) provides the bundled map when tiles are unavailable. Start with `VITE_OSM_TILE_URL=off` to rehearse with only that bundled map. The warnings follow Environment Agency severity terminology and are seeded demo scenarios.

Run `npm test` for the workflow and payment checks and `npm run build` for the TypeScript and build checks. The project follows [the build manual](ReliefFlow_AI_Build_Manual_v2.md).

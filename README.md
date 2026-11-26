# Safe Harbor

SafeHarbor brings together flood relief applications, site visits, decisions and simulated payments in one workspace.

## Run locally

Use Node.js 22.13 or newer. In Windows PowerShell, `npm.cmd` also works if the script shim is blocked.

```sh
npm ci
npm run dev
```

Open the address printed in the terminal. To serve the production build, run `npm run build` and then `npm start`. Changes are saved to the current browser. Use a single browser tab for the demo.

## Shareholder walkthrough

1. Start as **Reviewer 01**. Select **York** to show why a Flood Alert cannot open a response. Select **Chiswick** and open it with the default **£10,000** budget.
2. Switch to **James May**, select Chiswick and apply. Enter **8 Riverside Road** and **W4 0ZZ**, choose floodwater in the home and temporary displacement, enter one adult and three children, and confirm that James lives at the address. Submit and note the reference. The estimate is **£675**. **Guest applicant** starts with blank name and email fields. James May, Daniel Reed and Priya Shah provide editable starting details.
3. Switch to **Field Officer 01**, open the site visit and confirm severe damage, the link to the address and displacement. Correct the child count to two and mark the visit verified. The verified award becomes **£600**.
4. Switch to **Reviewer 01**, open the verified application and choose **Approve and pay**. The programme goes from **£10,000 to £9,400** and the simulated wallet from **£0 to £600**. Repeat the payment request to demonstrate that it returns the original payment reference and preserves the balances.
5. Switch back to **James May**, choose **Track my application**, and enter the reference and surname **May**. Confirm receipt. The reviewer dashboard shows **£600 issued** and **£600 confirmed** for the same payment.
6. Submit another application as James May for a different address in Tewkesbury, such as **21 Quay Lane, GL20 0ZZ**. The second application appears in the reviewer’s **Flagged** queue and needs a decision before it can be paid. Try **14 Mill Lane, GL20 5ZZ** to show the existing household block. Use **Reset demo data** to start a new walkthrough.

## Demo data and map attribution

All incidents, people, application entries, grant rules, and balances are fictional or simulated. The default map uses [OpenStreetMap tiles](https://www.openstreetmap.org/copyright) with attribution. [Natural Earth](https://www.naturalearthdata.com/) provides the bundled map when tiles are unavailable. Start with `VITE_OSM_TILE_URL=off` to rehearse with only that bundled map. The warnings follow Environment Agency severity terminology and are seeded demo scenarios.

Run `npm test` for the workflow and payment checks and `npm run build` for the TypeScript and build checks. The project follows [the build manual](ReliefFlow_AI_Build_Manual_v2.md).

# SafeHarbor prototype decisions

- The coverage check ignores spaces and case, checks postcode length, and compares the outward prefix with the incident’s area. Names have length limits and email addresses use standard format validation.
- Closing applications stops new submissions. The reviewer can still finish and pay applications already submitted to that response.
- A distinct-households decision sends the application to a site visit when verified findings are missing. With verified findings, it returns to the review queue.
- A matching full name across addresses or incident areas puts the newer application on hold. The reviewer can assess the overlap and record the reason for a decision.
- The interactive Leaflet map uses the bundled Natural Earth basemap when tiles are unavailable. Incident warnings and estimates come from the three fictional seed records.

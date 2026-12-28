# Department Academic Credit & Certificate Verification Policy (AY 2026–27)

## §1.1 Internship Minimum Duration
All undergraduate internships submitted for academic credit or activity points must span at least **4 continuous weeks** (minimum 120 hours of documented work). Dates must fall within the current academic year window (`2026-01-01` to `2026-12-31`). Short internships under 4 weeks trigger `SHORT_DURATION` and cannot be approved automatically; the student must submit a combined letter or complete an extension.

## §1.2 Split or Virtual Internships
Two separate 2-week virtual internships may be escalated for faculty exception review **only** if both are from approved organizations, accompanied by mentor completion logs, and total at least 4 weeks combined. The coordinator must record the exception justification in the Master Sheet audit note.

## §2.1 MOOC and NPTEL Course Equivalence
Online courses from **NPTEL, SWAYAM, Coursera, edX, Udacity, and Infosys Springboard** must show a minimum of **30 hours** (or 4+ weeks of graded coursework) and a verifiable credential ID or URL. Courses under 30 hours trigger `SHORT_DURATION` unless paired with an instructor-signed syllabus certificate.

## §2.2 External Vendor Certifications (Oracle, AWS, Google, Microsoft)
Industry vendor certifications—such as **Oracle Certified Foundations Associate, AWS Cloud Practitioner, Google Cloud, Microsoft Learn, Cisco, IBM, Red Hat, Databricks, and CompTIA**—frequently print **only a single issue date**, omit college roll numbers, and do not list study hours. These certificates MUST NOT be rejected solely for missing a start date, roll number, or hour count. Coordinators should verify the issue date falls inside the academic year, check the credential ID against the issuer portal when needed, and confirm the student name matches the class list (`EXTERNAL_VENDOR_NAME_CHECK`).

## §3.1 Workshops and Hackathons
Technical workshops require at least **8 hours** of verified participation (`SHORT_DURATION` if lower). Hackathons and buildathons require at least **16 hours** of documented participation or finalist recognition from a recognized body (e.g., Smart India Hackathon, IEEE Chapter, university clubs).

## §4.1 Authorized Signatures, Seals, and Missing Details
Every non-digital-badge certificate must display a visible handwritten or verifiable digital signature from an authorized HR officer, faculty member, director, or executive signatory. A blank footer label reading "Signature" without ink or verified title does **not** satisfy this rule and triggers `MISSING_SIGNATURE` (`NEEDS_REVIEW`). Request a signed re-upload via email if neither a signature nor a verifiable online credential URL is present.

## §5.1 Name Variations, Initials, and Typos
Certificates showing abbreviated first names (e.g., `R. Kumar` vs. roster `Rahul Kumar`) or minor single-character spelling typos trigger `ROSTER_FUZZY_REVIEW`. The coordinator may approve after confirming the roll number or institutional email matches the student record. Major mismatches belonging to a different individual (`ROSTER_NOT_FOUND`) must be rejected immediately.

## §6.1 Duplicate Submissions and Academic Integrity
Each certificate may be claimed for credit **exactly once**. The system computes raw `SHA-256` file hashes and normalizes `(issuer, credential_id)` pairs to detect repeat uploads (`DUPLICATE_CERT`). Duplicate claims must be rejected with a clear audit note referencing the earlier submission ID; deliberate tampering should be escalated to the Head of Department.

## §7.1 Scan Quality, Blurry Photos, and Re-upload Procedure
Mobile photos that are blurry, heavily tilted, glare-washed, or cropped at corners (`LOW_IMAGE_QUALITY` / `LOW_CONFIDENCE`) cannot be reliably audited. Do not approve illegible documents. Click **Request Re-upload** and instruct the student to upload the original PDF or a sharp, full-page uncropped image showing name, issuer, date, credential ID, and signature within 5 working days.

## §8.1 Unlisted or New Issuers Escalation
When a certificate comes from an organization not yet listed on the 130-issuer approved whitelist (`UNAPPROVED_ISSUER`), the coordinator should verify the issuer's official website and registration details. If legitimate, add the issuer under **Policy Rules → Approved Issuer Whitelist** (bumping the policy version) so future batches recognize it automatically.

## §9.1 Outside Academic Year Window and Condonation
Certificates issued before `2026-01-01` or after `2026-12-31` trigger `OUTSIDE_AY_WINDOW`. Prior-year certificates may only be considered for credit if the student was on approved medical/academic leave or holds written condonation signed by the Dean or HoD. Otherwise, reject and request a current-cycle credential.

# Submission Deliverables Checklist

This folder contains the clean, submission-ready repository package for the **Hotel Rate Comparator using Temporal Workflows** assessment (excluding `node_modules`, build artifacts, and the prompt `.docx`).

## Included Items
- `README.md` — Setup instructions, architecture overview, scripts, scenario coverage, and known limitations/assumptions
- `package.json` — Root workspace scripts (`dev:temporal`, `dev:backend`, `dev:worker`, `dev:frontend`, `test:all`, `start`)
- `run-tests.sh` — Single-command verification script (typechecks, frontend build, unit tests, Temporal workflow tests, security tests, latency benchmark)
- `run-site.sh` — Single-command full-stack launcher (Temporal Dev Server + Backend API + Worker + Frontend UI + auto-open browser)
- `backend/` — Node.js + TypeScript + Express + Temporal SDK + Mock Suppliers + Vitest test suite
- `frontend/` — React + TypeScript + Tailwind + React Bits UI

## Final GitHub Submission Step
To publish to GitHub and grant access as instructed in the assessment document:
```bash
cd deliverables
git init
git add .
git commit -m "Implement Hotel Rate Comparator with Temporal Workflows"
git remote add origin <your-github-repo-url>
git push -u origin main
```
Then add **`kaushal@tripare.com`** as a read-access collaborator in your GitHub repository settings (**Settings → Collaborators → Add people**).

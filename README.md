# Evrima Object Reference

Searchable reference for the Unreal Engine classes, structs, enums, fields, and
methods exposed by The Isle: Evrima’s dedicated server. The site is statically
generated from the UE4SS object dump in `UE4SS_ObjectDump.txt`.

## Updating

With Git LFS installed and a clean tracked working tree, run from the
repository root:

    git lfs pull
    deno task update /path/to/new-dump.txt 0.22.165

The update task compares the existing and incoming dumps, appends the
comparison to `changes.json`, replaces `UE4SS_ObjectDump.txt`, updates `VERSION`,
and commits all changes with `Update Evrima dump from <old> to <new>`.
It leaves the supplied dump intact, rejects duplicate versions and gaps in
recorded history, and checks that the staged dump is a Git LFS pointer. It rolls
back its own changes if the update fails before the commit, provided HEAD has
not moved. Unrelated untracked files are not included. Do not run concurrent
Git operations. Review the commit and push it when ready:

    git show --stat HEAD
    git push

Pushing to `main` rebuilds and deploys the site. The single changelog page
(`changes`) defaults to the previous and current versions. Select any two
recorded versions to see their net differences (like `git diff`, not
`git log -p`). Reverse and same-version comparisons are supported. Selections
are shareable via `changes?from=<old>&to=<new>`.

The comparison ignores runtime addresses and resolves type references to their
full paths. It tracks types, inheritance, fields (including offsets), method
signatures, and enum values understood by the existing parser. The archive is
chronological, with stable type/member ordering, two-space indentation, and
LF line endings. Old entries are preserved. The archive must form a continuous
chain ending at `VERSION` before building or updating.

### Historical backfill

To generate a comparison from separately retrieved dumps without replacing the
current dump or committing:

    deno task changes /path/to/new.txt 0.22.164 /path/to/old.txt 0.21.784

Comparisons can extend either end of the chain. Start with a pair, then add
adjacent transitions until the chain reaches the current version. Commit the
resulting `changes.json`. Do not manually edit the historical declarations.

## Building

Requires [Deno](https://deno.com).

    deno task build
    deno task preview

The build parses the dump, bundles the app with Vite, and renders every page to
static HTML in `dist/`.

## Deployment

Pushes to `main` deploy to Vercel (`vercel.json`) and to GitHub Pages as a
backup (`.github/workflows/pages.yml`).

- `SITE_URL`: absolute site URL used for canonical links, sitemaps, and
  `robots.txt`. Vercel sets it automatically. The GitHub Pages backup reads it
  from the `SITE_URL` repository variable, which should be the Vercel URL so the
  backup's canonical links point at the primary site.
- `INDEXNOW_KEY`: optional. When set, the build serves the key file, and
  production builds on Vercel submit the sitemap URLs to IndexNow.

## License

[GPL-3.0-only](COPYING)

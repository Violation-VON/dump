# Evrima Object Reference

Searchable reference for the Unreal Engine classes, structs, enums, fields, and
methods exposed by The Isle: Evrima’s dedicated server. The site is statically
generated from the UE4SS reflection JMap in `UE4SS.jmap`.

## Automated updates

The `Dump Evrima` workflow checks for new Steam builds hourly, generates a
reflection dump, and updates the changelog and site. Run the workflow with
`force` enabled to regenerate on demand.

## Building

Requires [Deno](https://deno.com) and Git LFS.

    git lfs pull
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

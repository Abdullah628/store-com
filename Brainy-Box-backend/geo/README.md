# GeoLite2 binary location

Drop `GeoLite2-City.mmdb` into this directory.

## Initial download

1. Sign up for a free MaxMind GeoLite2 account: https://www.maxmind.com/en/geolite2/signup
2. Generate a license key from the "Manage License Keys" section
3. Run:

```
GEOIP_LICENSE_KEY=your_key_here npm run geo:refresh
```

The script downloads the latest `.mmdb`, extracts it, and writes
`GeoLite2-City.mmdb` to this folder.

## Scheduled refresh

MaxMind updates the DB every Tuesday and Friday. Recommended: run
`npm run geo:refresh` weekly via cron. The activity-log middleware
picks up the new file on next process restart (the Reader caches the
file contents in memory at startup).

## Without a DB

If the file is missing the activity log still works — it just stores
`""` for every geo field instead of city / region / country.

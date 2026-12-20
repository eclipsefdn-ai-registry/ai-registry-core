# AI Registry search

The search API at `https://ai.open-vsx.org/api/v1/search`, run as an AWS Lambda
(`nodejs` runtime, handler `index.handler`) and reached through the website's
nginx. It searches the published feed, `/api/v1/all.json`, and nothing else.

## API

```
GET /api/v1/search?q=<text>&type=<type>&org=<org id>&limit=<n>&offset=<n>
```

| Parameter | Meaning                                                                                                                                                                                                                                                                                                          |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `q`       | Optional. Words that must all match the name, the id (the last part of its namespace and its path), the description, a plugin's keywords or its contained skills' names. Prefixes match (`kube`), and words of five letters or more forgive a typo. Without `q`, every entry the filters keep is listed by name. |
| `type`    | Optional, repeatable, any of: `mcp`, `skill`, `plugin`, `agent`, `sandbox-tool`, `sandbox-feature`.                                                                                                                                                                                                              |
| `org`     | Optional, repeatable: keeps entries approved by any of these organizations, approvals held via trust included.                                                                                                                                                                                                   |
| `limit`   | 1 to 100, default 20.                                                                                                                                                                                                                                                                                            |
| `offset`  | Default 0.                                                                                                                                                                                                                                                                                                       |

```json
{
  "total": 49,
  "offset": 0,
  "limit": 20,
  "results": [
    {
      "type": "mcp",
      "id": "io.github.github/github-mcp-server",
      "score": 51.245,
      "entry": {}
    }
  ]
}
```

`entry` is the entry as it is in `all.json`. `score` is present only with `q`;
higher is better, and it means nothing across different queries.

An invalid request gets a `400` with `{"error": {"code", "message"}}`
(`unknown_parameter`, `invalid_query`, `invalid_type`, `unknown_org`,
`invalid_limit`, `invalid_offset`). A `503` means the feed couldn't be read and
the function had none read before.

## Freshness

Every request reads `all.json` as a conditional GET with the last ETag: an
unchanged feed answers `304` and the index already built is reused, a new one
is read and indexed. Results follow each consolidation without a deploy. When
the feed can't be read, the last index is served.

Paging is by offset, so a consolidation landing between two pages can shift
the second.

## Deploying

`.github/workflows/deploy-search.yml` deploys on every push to `main` that
touches `lambda/`, and on demand. It needs the repository secrets
`SEARCH_LAMBDA_AWS_ACCESS_KEY_ID` and `SEARCH_LAMBDA_AWS_SECRET_ACCESS_KEY`
and the variables `SEARCH_LAMBDA_AWS_REGION` and `SEARCH_LAMBDA_FUNCTION_NAME`.

```bash
npm run lambda:build   # bundles to lambda/dist/index.mjs
```

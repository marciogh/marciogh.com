# marciogh.com

[marciogh.com](https://marciogh.com) is my personal site: a chat that answers questions about my work, using
documents I keep in an S3 folder.

```
Browser -> CloudFront + firewall
             |- /app/*  -> S3 website (frontend/)
             |- /api/*  -> Lambda (backend/) -> DynamoDB limits
                                             -> Bedrock Knowledge Base (search)
                                             -> Bedrock model (answer)

s3://marciogh-knowledge/documents/ -> SQS -> Lambda -> Knowledge Base sync
```

- **Frontend:** React, Vite, Tailwind and [assistant-ui](https://www.assistant-ui.com/)
- **Backend:** TypeScript on Lambda, with streamed answers
- **Infrastructure:** Terraform, deployed by GitHub Actions from `main` only

## Documents

Anything in `s3://marciogh-knowledge/documents/` is used for answers. Deleting a file removes it.

> **Treat this folder as public.** Visitors can ask the chat to repeat what is in it.

```sh
aws s3 cp resume.pdf s3://marciogh-knowledge/documents/
```

Changes take about 10 minutes to appear. Files can be `.txt`, `.md`, `.html`, `.pdf`, `.doc`, `.docx`, `.csv`,
`.xls` or `.xlsx`, up to 50 MB each. To see whether a sync worked, and which files failed:

```sh
cd terraform
aws bedrock-agent list-ingestion-jobs \
  --knowledge-base-id "$(terraform output -raw knowledge_base_id)" \
  --data-source-id "$(terraform output -raw data_source_id)" \
  --sort-by attribute=STARTED_AT,order=DESCENDING --max-results 5
```

## Cost and limits

The limits are in [`terraform/variables.tf`](terraform/variables.tf):

| Limit | Default |
|---|---|
| Bedrock spending a month | $5 |
| Questions from one address | 50 an hour, 100 a day |
| Questions for the whole site | 500 a day |
| Any requests from one address | 300 in 5 minutes |

Each question reserves its highest possible cost before the model is called, and the rest is returned afterwards.
If the limits can't be checked, the question is refused. As a backstop, an AWS budget of $10 (without domain
renewals) blocks the chat from Bedrock.

**To switch the chat off now**, stop its Lambda. The next deployment turns it back on:

```sh
aws lambda put-function-concurrency --function-name marciogh-chat --reserved-concurrent-executions 0
```

To keep it off, set `monthly_cap_usd` to `0` and deploy. If the budget switched the chat off, it stays off until you
detach the `marciogh-deny-bedrock` policy from the `marciogh-chat` role.

Question text is logged for 14 days. Addresses and answers are not.

## Development

Needs Node 24. The local API gives fake answers, so it costs nothing.

```sh
cd backend && npm ci && npm run dev     # http://localhost:8787
cd frontend && npm ci && npm run dev    # http://localhost:5173/app/
```

Run `npm test` in either folder. The limit tests are skipped unless DynamoDB Local is running:

```sh
docker run --rm -d -p 8123:8000 amazon/dynamodb-local
DYNAMODB_ENDPOINT=http://127.0.0.1:8123 npm test
```

## Deployment

Pushing to `main` tests, applies `terraform/` and publishes the site. Pull requests are only tested.

`terraform/bootstrap/` holds the state bucket, the budget and every IAM role. It is applied by hand, so that GitHub
Actions can't change its own permissions. It needs a `terraform.tfvars` file with `alert_email = "..."`.

To preview the frontend at `/next/`:

```sh
cd frontend && BASE_PATH=/next/ npm run build && ./publish.sh next
```

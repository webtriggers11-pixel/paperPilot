# Gemini: PDF + prompt in, JSON out

**Tested:** 2026-12-11 · **Status:** research note, not an accepted decision.
Write an ADR when the invoice extraction feature is planned.

## Result

Gemini takes a PDF and a prompt and returns JSON matching a schema we define.
Test input: one clean, one-page, computer-generated invoice with two line items.
One extraction run per model.

| Model | Result | Time |
|---|---|---|
| `gemini-flash-lite-latest` (text test resolved to `gemini-3.5-flash-lite`) | all fields correct | 3.7s |
| `gemini-3.8-flash` | all fields correct | 6.8s |
| `gemini-flash-latest` | all fields correct | 6.9s |

The one-page PDF used 528 input tokens.

**Not tested:** scans, photos, multi-page invoices, complex tables, other
languages, real supplier invoices.

## Problems seen

- `gemini-flash-latest` failed 5 of 5 text requests earlier that day: four 503
  "high demand" errors and one 60s timeout. It worked later. We need timeouts,
  retries with backoff, and a fallback model.
- `gemini-2.5-flash` returns 404 for new users.
- `-latest` names can change model without notice. Pin a version in production.

## Request

`POST https://generativelanguage.googleapis.com/v1beta/models/<MODEL>:generateContent`
Headers: `Content-Type: application/json`, `X-goog-api-key: $GEMINI_API_KEY`

```json
{
  "contents": [{
    "parts": [
      { "inline_data": { "mime_type": "application/pdf", "data": "<BASE64_PDF>" } },
      { "text": "Extract the invoice details from this PDF." }
    ]
  }],
  "generationConfig": {
    "responseMimeType": "application/json",
    "responseSchema": {
      "type": "OBJECT",
      "properties": {
        "invoice_number": { "type": "STRING" },
        "vendor": { "type": "STRING" },
        "date": { "type": "STRING" },
        "currency": { "type": "STRING" },
        "total": { "type": "NUMBER" },
        "items": {
          "type": "ARRAY",
          "items": {
            "type": "OBJECT",
            "properties": {
              "name": { "type": "STRING" },
              "quantity": { "type": "NUMBER" },
              "unit_price": { "type": "NUMBER" }
            },
            "required": ["name", "quantity", "unit_price"]
          }
        }
      },
      "required": ["invoice_number", "vendor", "date", "currency", "total", "items"]
    }
  }
}
```

The JSON is a string in `candidates[0].content.parts[].text`. Parse it.

## Rules for using it

- The schema guarantees structure, not correct values. Check totals, tax and
  duplicates in our own code.
- Make fields that may be missing nullable, so the model is not pushed to invent them.
- A confidence score written by the model is not a measured probability. Test it
  against real invoices before using it to skip human review.
- PDF limits: 50 MB and 1,000 pages. Files API uploads are kept for 48 hours.
- Use a billing-enabled project for customer invoices. On unpaid use, Google's
  terms allow human review of the data and say not to submit confidential information.
- Keep the key in a git-ignored `.env`. The key used for this test was shared in
  chat and must be replaced.

## Framework choice

The human plans to use **Langfuse** later to trace LLM cost (2026-12-11).
The rest is a recommendation, awaiting the human's decision.

| Part | Choice | When |
|---|---|---|
| Model calls | `google-genai` SDK | extraction feature |
| Output schema and validation | Pydantic (already in the backend through FastAPI) | extraction feature |
| Background jobs | RabbitMQ through `aio-pika` (already a dependency) | extraction feature |
| Tracing and cost | Langfuse | later |
| Second provider | Claude Haiku 5.5 through the `anthropic` SDK, selected from env | extraction feature |
| LangChain | not used; two providers fit behind our own interface. Revisit for multi-step agents | - |
| LangSmith | not used; Langfuse does this job | - |

### Make Langfuse easy to add

- Send every model call through one function of our own. Langfuse is then added in one place.
- From day one, store per call: invoice ID, customer ID, model, prompt version,
  input / output / thinking tokens, latency, retries, status. Gemini returns
  tokens in `usageMetadata` and the actual model in `modelVersion`.
- Count thinking tokens. In our test `gemini-3.8-flash` used 84 output tokens plus
  234 thinking tokens; `gemini-flash-lite-latest` reported 149 output and no thinking tokens.
- Log the actual model, not a `-latest` alias. Langfuse infers cost by matching the
  model name to a price, so check that each model we use has one.

### Langfuse notes

- Two ways to connect: the OpenInference instrumentor for `google-genai` (automatic),
  or a manual `generation` with `usage_details` / `cost_details`.
  Prefer manual: we choose what is sent, so PDFs and invoice values can stay out of traces.
- Self-hosting keeps traces on our servers but needs web, worker, Postgres, ClickHouse,
  Redis and S3-compatible storage. Cloud is less work, but another company receives the traces.
  Decide when Langfuse is added.
- Not checked yet: licence terms, cloud price, built-in masking.

**Do first:** a test set of real invoices with known correct answers.

`google-genai` and `langfuse` are new dependencies; each needs human approval.

## Switching provider from env (human requirement, 2026-12-11)

The AI provider must be changeable from environment variables, with no code change.
Design only; not built. Names follow the backend's existing `PAPERPILOT_` prefix.

```bash
PAPERPILOT_LLM_PROVIDER=gemini            # gemini | claude
PAPERPILOT_LLM_FALLBACK_PROVIDER=         # empty = no fallback
PAPERPILOT_GEMINI_MODEL=gemini-3.5-flash-lite
PAPERPILOT_GEMINI_API_KEY=
PAPERPILOT_CLAUDE_MODEL=claude-haiku-5-5
PAPERPILOT_CLAUDE_API_KEY=
```

- One interface, `extract_invoice(pdf) -> Invoice`, with one adapter per provider.
  The rest of the app never imports a provider SDK.
- One `Invoice` Pydantic model for both. Each adapter handles its own schema format,
  errors, refusals and token counts, and returns the same result and usage record.
- Each provider has its own model variable, so switching changes one line.
- Settings are read at startup: restart the API and workers after a change.
- Fail at startup if the provider name is unknown, or the key is missing for the
  selected or fallback provider. Keys are `SecretStr`.
- Use the fallback only for timeouts, 429 and 5xx, after retries. Record which
  provider produced each invoice.
- The fallback sends customer invoices to a second company, so it is off by default.
- Run the same contract tests against both adapters, and the real-invoice test set
  before switching: prompts and accuracy do not carry over automatically.

### Claude Haiku 5.5 (second option, not tested by us)

- `claude-haiku-5-5` through the `anthropic` SDK. Documented: PDF input and structured
  output with a Pydantic model (`client.messages.parse(..., output_format=Invoice)`).
- Limits: 600 pages, 32 MB per request.
- Price per 1M tokens (reference cached 2026-11-03, re-check): $0.10 in / $0.50 out;
  prompts over 100K tokens $0.50 / $2.50.
- `anthropic` is a new dependency and needs human approval.

## Sources

- https://ai.google.dev/gemini-api/docs/document-processing
- https://ai.google.dev/gemini-api/docs/files
- https://ai.google.dev/gemini-api/terms
- https://langfuse.com/integrations/model-providers/google-gemini
- https://langfuse.com/docs/observability/features/token-and-cost-tracking
- https://langfuse.com/resources/engineering/how-to-self-host-langfuse

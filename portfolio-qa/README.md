# Payment Gateway API — QA Test Suite
**Portfolio Project · API QA Specialist · Fintech Domain**

---

## Overview
End-to-end API test suite for Stripe payment gateway covering functional testing, schema validation, negative scenarios, and performance/load testing under simulated production traffic.

**Tech stack:** Postman · Newman · k6 · GitHub Actions

---

## What's included

| File | Purpose |
|------|---------|
| `stripe-payment-api.postman_collection.json` | 12 functional test cases across auth, customer, and payment intent flows |
| `stripe-load-test.k6.js` | Load test with 3 scenarios: baseline (50 VUs), peak (300 VUs), spike (500 VUs) |

---

## Test coverage

### Postman Collection (12 test cases)
| # | Endpoint | Type |
|---|----------|------|
| TC-001 | GET /customers | Auth — valid key |
| TC-002 | GET /customers | Auth — invalid key (negative) |
| TC-003 | GET /customers | Auth — missing header (negative) |
| TC-004 | POST /customers | Create customer — happy path |
| TC-005 | POST /customers | Create customer — missing email (negative) |
| TC-006 | GET /customers/:id | Retrieve by ID |
| TC-007 | GET /customers/:id | Non-existent resource (negative) |
| TC-008 | POST /payment_intents | Create intent — happy path |
| TC-009 | POST /payment_intents | Zero amount (negative) |
| TC-010 | POST /payment_intents | Missing currency (negative) |
| TC-011 | GET /payment_intents/:id | Retrieve intent |
| TC-012 | GET /payment_intents | List with pagination |

### k6 Load Test — Scenarios
| Scenario | VUs | Duration | Purpose |
|----------|-----|----------|---------|
| Baseline | 50 | 2 min | Normal traffic validation |
| Peak load | 0 → 300 | 5 min | Sustained high traffic |
| Spike | 0 → 500 | ~90s | Sudden traffic burst |

### SLA Thresholds
- p95 response time < 2000ms
- p99 response time < 3000ms (peak load)
- Error rate < 1%
- HTTP failure rate < 0.5%

---

## Setup & run

### Prerequisites
- [Postman](https://postman.com) or [Newman](https://www.npmjs.com/package/newman)
- [k6](https://k6.io/docs/getting-started/installation/)
- Stripe account (free) — get test key at [dashboard.stripe.com/test/apikeys](https://dashboard.stripe.com/test/apikeys)

### 1. Run Postman collection (Newman)
```bash
npm install -g newman newman-reporter-htmlextra

newman run stripe-payment-api.postman_collection.json \
  --env-var "stripe_secret_key=sk_test_YOUR_KEY" \
  --reporters cli,htmlextra \
  --reporter-htmlextra-export report.html
```

### 2. Run k6 load test
```bash
# Basic run
k6 run -e STRIPE_TEST_KEY=sk_test_YOUR_KEY stripe-load-test.k6.js

# With InfluxDB + Grafana output
k6 run -e STRIPE_TEST_KEY=sk_test_YOUR_KEY \
  --out influxdb=http://localhost:8086/k6 \
  stripe-load-test.k6.js
```

---

## Key findings (example from test run)
- Identified p95 latency spike on `POST /payment_intents` under 300+ concurrent users (avg 1,847ms vs 420ms baseline)
- All negative test cases returned expected error codes and messages
- Pagination on list endpoints validated correctly with `has_more` field
- Zero amount and missing currency edge cases properly rejected with `invalid_request_error`

---

*Built for QA portfolio demonstration. All tests run against Stripe's test environment — no real transactions processed.*

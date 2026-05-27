/**
 * k6 Load Test — Payment Gateway API
 * Portfolio project: API QA Specialist (Fintech)
 *
 * Scenarios:
 *   1. Baseline load    — 50 concurrent users, 2 minutes
 *   2. Peak load        — ramp to 300 users, hold 3 minutes
 *   3. Spike test       — sudden spike to 500 users
 *
 * Run:
 *   k6 run stripe-load-test.js
 *
 * With Grafana output:
 *   k6 run --out influxdb=http://localhost:8086/k6 stripe-load-test.js
 *
 * Replace STRIPE_TEST_KEY with your actual sk_test_... key
 */

import http from "k6/http";
import { check, group, sleep } from "k6";
import { Rate, Trend, Counter } from "k6/metrics";

// ─── Custom Metrics ───────────────────────────────────────────────
const errorRate         = new Rate("payment_error_rate");
const createIntentTrend = new Trend("create_payment_intent_duration", true);
const retrieveTrend     = new Trend("retrieve_payment_intent_duration", true);
const failedPayments    = new Counter("failed_payment_intents");

// ─── Config ───────────────────────────────────────────────────────
const BASE_URL = "https://api.stripe.com/v1";
const API_KEY  = __ENV.STRIPE_TEST_KEY || "sk_test_YOUR_KEY_HERE";

const HEADERS = {
  Authorization: `Bearer ${API_KEY}`,
  "Content-Type": "application/x-www-form-urlencoded",
};

// ─── Thresholds (SLA targets) ─────────────────────────────────────
export const options = {
  scenarios: {
    baseline: {
      executor: "constant-vus",
      vus: 50,
      duration: "2m",
      tags: { scenario: "baseline" },
    },
    peak_load: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "1m", target: 150 },   // ramp up
        { duration: "3m", target: 300 },   // hold peak
        { duration: "1m", target: 0 },     // ramp down
      ],
      startTime: "2m30s",
      tags: { scenario: "peak_load" },
    },
    spike: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "10s", target: 500 },  // sudden spike
        { duration: "1m",  target: 500 },  // hold spike
        { duration: "10s", target: 0 },    // drop off
      ],
      startTime: "8m",
      tags: { scenario: "spike" },
    },
  },

  thresholds: {
    // 95% of requests must complete below 2s
    http_req_duration: ["p(95)<2000"],
    // 99% of requests must complete below 3s
    "http_req_duration{scenario:peak_load}": ["p(99)<3000"],
    // Error rate must stay below 1%
    payment_error_rate: ["rate<0.01"],
    // Create payment intent p95 under 1.5s
    create_payment_intent_duration: ["p(95)<1500"],
    // HTTP failures under 0.5%
    http_req_failed: ["rate<0.005"],
  },
};

// ─── Helper: encode form body ─────────────────────────────────────
function formBody(params) {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
}

// ─── Main test flow ───────────────────────────────────────────────
export default function () {
  let paymentIntentId = null;

  // ── Group 1: Create Customer ────────────────────────────────────
  group("Create Customer", function () {
    const res = http.post(
      `${BASE_URL}/customers`,
      formBody({
        email: `qatest+${__VU}_${__ITER}@example.com`,
        name: "Load Test User",
        description: "k6 load test customer",
      }),
      { headers: HEADERS }
    );

    const ok = check(res, {
      "customer created — status 200":    (r) => r.status === 200,
      "customer id starts with cus_":     (r) => r.json("id")?.startsWith("cus_"),
      "response time < 2000ms":           (r) => r.timings.duration < 2000,
    });

    errorRate.add(!ok);
  });

  sleep(0.5);

  // ── Group 2: Create Payment Intent ─────────────────────────────
  group("Create Payment Intent", function () {
    const amount = Math.floor(Math.random() * 90000) + 10000; // $100–$1000
    const res = http.post(
      `${BASE_URL}/payment_intents`,
      formBody({
        amount:      amount,
        currency:    "usd",
        description: `Load test payment — k6 VU${__VU} ITER${__ITER}`,
      }),
      { headers: HEADERS }
    );

    createIntentTrend.add(res.timings.duration);

    const ok = check(res, {
      "payment intent created — status 200":      (r) => r.status === 200,
      "payment intent id starts with pi_":        (r) => r.json("id")?.startsWith("pi_"),
      "status is requires_payment_method":        (r) => r.json("status") === "requires_payment_method",
      "client_secret present":                    (r) => !!r.json("client_secret"),
      "amount matches request":                   (r) => r.json("amount") === amount,
      "response time < 2000ms":                   (r) => r.timings.duration < 2000,
    });

    if (!ok) {
      failedPayments.add(1);
      errorRate.add(1);
    } else {
      errorRate.add(0);
      paymentIntentId = res.json("id");
    }
  });

  sleep(0.5);

  // ── Group 3: Retrieve Payment Intent ───────────────────────────
  if (paymentIntentId) {
    group("Retrieve Payment Intent", function () {
      const res = http.get(
        `${BASE_URL}/payment_intents/${paymentIntentId}`,
        { headers: HEADERS }
      );

      retrieveTrend.add(res.timings.duration);

      check(res, {
        "retrieve — status 200":        (r) => r.status === 200,
        "correct id returned":          (r) => r.json("id") === paymentIntentId,
        "response time < 1500ms":       (r) => r.timings.duration < 1500,
      });
    });
  }

  sleep(0.5);

  // ── Group 4: List Payment Intents ───────────────────────────────
  group("List Payment Intents", function () {
    const res = http.get(
      `${BASE_URL}/payment_intents?limit=10`,
      { headers: HEADERS }
    );

    check(res, {
      "list — status 200":            (r) => r.status === 200,
      "returns list object":          (r) => r.json("object") === "list",
      "data is array":                (r) => Array.isArray(r.json("data")),
      "has_more field exists":        (r) => r.json("has_more") !== undefined,
      "response time < 2000ms":       (r) => r.timings.duration < 2000,
    });
  });

  sleep(1);
}

// ─── Setup: validate API key before test ─────────────────────────
export function setup() {
  const res = http.get(`${BASE_URL}/customers?limit=1`, { headers: HEADERS });
  if (res.status !== 200) {
    throw new Error(`Setup failed — invalid API key or connectivity issue. Status: ${res.status}`);
  }
  console.log("✓ API key validated. Starting load test...");
  return { validated: true };
}

// ─── Teardown: summary log ────────────────────────────────────────
export function teardown(data) {
  console.log("Load test complete. Check thresholds above for pass/fail summary.");
}

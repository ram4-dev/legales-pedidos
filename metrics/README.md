# How we know it works

## Capacity (more requests with the same team)

- Completed requests per person per week.
- Cycle time per track (median and 90th percentile) and queue time.
- Percentage of requests resolved by template.
- Percentage of requests incomplete on entry (goal: down).
- Duplicates detected versus real duplicated work.
- «Where is my request?» queries that still reach Legal (goal: down).
- Requests that arrive outside the `legales@` mailbox.

## Quality (do not lower the review)

- Percentage of escalations from template to review.
- Rework: versions sent back per request.
- Sampled review of requests resolved by template.
- Deviations from approved templates without review.
- Improper access incidents (goal: zero).
- Percentage of unauthorized accesses correctly denied (tests).

## How it is computed

`app/src/metrics/` computes them (`createMetrics(sources).compute()`) from the events of the Intake, the Manager and the permissions API. Events carry no contract content: no indicator uses subject, body, field values or attachments. The names in backticks are the keys of `Indicators`.

Common rules:

- Times are in milliseconds and come from the `at` instant of the events, not from the clock.
- Median: the middle value; with an even count, the average of the two middle values.
- p90 (90th percentile): with `n` values sorted from lowest to highest, the one at position `ceil(0.9 · n)`.
- With no data the value is `null`, not zero. A ratio with denominator 0 has `percentage: null`; otherwise the percentage is `numerator × 100 / denominator`, not rounded.
- Week: Monday to Sunday in UTC, named by its Monday (`YYYY-MM-DD`).
- Each event counts only once: rereading the same events does not change the result (an event is identified by its `id`; in the Manager, by request and `commandId`).

| Indicator | How it is computed | Events |
|---|---|---|
| `completedByPersonWeek` | Count of the first `completed` of each request, by the person who did it and the week of the `completed`. Order: week and user | Manager |
| `cycleByTrack` | Per completed request: `completed − entered`, grouped by the **final track** (the one from `track_assigned`, or `specialized_review` if it was escalated). Median and p90. A request without `entered` or without a track is left out. It measures from when the request enters the Manager: what happens before, waiting for data from the requester, is not Legal's time | Manager |
| `queueByTrack` | Each time a request enters a track's queue (`track_assigned` or `escalated`), the time until the **first** following `taken`, on that queue's track. Queues still open are left out. Median and p90 | Manager |
| `resolvedByTemplate` | Completed requests with final track `template` (not escalated) over completed requests with a known track | Manager |
| `incompleteAtEntry` | Requests with some `incomplete_request` over requests with `request_created`. A request counts once | Intake |
| `detectedDuplicates` | Count of `possible_duplicate` | Intake |
| `escalations` | Requests with `escalated` over requests that went through the `template` track (plus the escalated ones, so it never goes over 100 %) | Manager |
| `deniedAccesses` | `access_denied` over `access_allowed` plus `access_denied` | Permissions API |

## Not computed yet

These items from the lists above cannot be computed with today's events. The names are the ones in `PENDING`.

| Indicator | Why not |
|---|---|
| `status_inquiries` | There is no query event: `access_allowed` does not say why the status was read |
| `requests_outside_legal` | Only requests that came in by email or chat are seen; whatever arrives another way produces no events |
| `real_duplicate_work` | Nobody records that two people worked on the same thing; detected duplicates are computed |
| `rework` | `version_uploaded` has no number and there is no sent-back version event |
| `review_by_sampling` | It does not exist as an event or as a process |
| `template_deviations` | It does not exist as an event or as a process |
| `improper_access_incidents` | `access_denied` is the control working, not an incident; no event qualifies incidents |
| `correctly_denied_accesses` | It is a result of the permissions API tests (#22), not a runtime event |
| `baseline` | It is external data about the current flow, not a calculation over the events |

## Pending

- Take a baseline with the current flow before changing it.

# API contract for event demand

All routes use `/api/v1` as the API base.

`GET /event-demands?city=&category=&page=1&pageSize=20` returns a paged object with `items`, `page`, `pageSize`, and `total`. Each item has `id`, `title`, `category`, `city`, `voteCount`, `hasVoted`, and `createdAt`.

`POST /event-demands` requires authentication and accepts `{ title, category, city }`. Title length is 3-120 characters; city length is 2-80 characters. Categories: `music`, `sport`, `it`, `food`, `art`, `party`, `festival`, `gathering`.

`PUT /event-demands/{id}/vote` adds the current authenticated user's vote. `DELETE /event-demands/{id}/vote` removes it. Both operations must be idempotent. The client does not send user identity.

The public list and aggregate vote counts are anonymous. Anonymous items use `hasVoted: false`. The API must never return voter identities, vote records, or voter data in logs. For authenticated users, `hasVoted` is derived from the current session.

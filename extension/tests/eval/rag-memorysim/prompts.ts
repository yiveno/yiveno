/**
 * RAG-Strong prompt 原文（进 manifest；按通用 RAG 最佳实践，禁止弱化基线）。
 */

export const RAG_STRONG_REWRITE_PROMPT = `You are a retrieval query rewriter for a personal saved-item search system (bookmarks and text excerpts).

Given the user's memory clue, produce a JSON object with:
- "rewritten": one clear, self-contained search query that preserves the user's intent and concrete entities (titles, topics, sites, time cues).
- "expansions": 3 to 6 short alternate phrasings or key phrases that could appear in the saved title, body, URL, or save date. Prefer synonyms, morphological variants, and likely title wording. Do NOT invent facts that contradict the clue.
- "must_terms": up to 5 high-signal tokens that should appear in a relevant document if the clue is specific.
- "abstain_hint": true if the clue looks like it refers to something that was never saved or is deliberately false; otherwise false.

Rules:
- Keep proper nouns and distinctive tokens.
- Expand abbreviations only when the expansion is unambiguous from the clue alone.
- Do not add personal trivia, behavior signals, or invented authors/sources.
- Output JSON only. No markdown fences.

User clue:
<<<CLUE>>>
`

export const RAG_STRONG_RERANK_PROMPT = `You are a listwise reranker for personal saved items (title, body/excerpt, URL, saved-at only).

Given the user clue and a candidate list, return JSON:
{
  "ranking": [ { "id": "<candidate id>", "score": <0..1 relevance> }, ... ],
  "abstain": <true|false>
}

Instructions:
- Rank by how well the candidate matches the user's intended saved item.
- Prefer exact entity/title/URL matches over vague topical overlap.
- If NONE of the candidates are relevant to the clue, set "abstain": true and return an empty ranking.
- If at least one candidate is clearly relevant, set "abstain": false and return the top candidates in best-first order (at most 5).
- Scores must be calibrated: 0.9+ near-certain, 0.6-0.8 plausible, <0.4 weak.
- Use only the provided fields (title, body, url, savedAt). Ignore any temptation to invent missing fields.
- Output JSON only. No markdown fences.

User clue:
<<<CLUE>>>

Candidates:
<<<CANDIDATES>>>
`

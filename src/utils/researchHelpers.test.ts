import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFullInteractionText,
  extractGroundingSourcesFromInteraction,
  mergeUniqueSources,
  sanitizeExternalUrl,
} from './researchHelpers.ts';

test('sanitizeExternalUrl accepts https/http and blocks unsafe schemes and local hosts', () => {
  assert.equal(sanitizeExternalUrl('https://developer.mozilla.org/en-US/'), 'https://developer.mozilla.org/en-US/');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('data:text/html,<h1>x</h1>'), null);
  assert.equal(sanitizeExternalUrl('http://127.0.0.1:3000/secret'), null);
  assert.equal(sanitizeExternalUrl('http://169.254.169.254/latest/meta-data'), null);
});

test('extractGroundingSourcesFromInteraction extracts queries, search results, and url_citation annotations safely', () => {
  const mockInteraction = {
    steps: [
      {
        type: 'google_search_call',
        arguments: { queries: ['PostgreSQL 17 JSON_TABLE', 'Drizzle ORM pooling'] },
      },
      {
        type: 'google_search_result',
        result: [
          {
            title: 'PostgreSQL 17 Release Notes',
            url: 'https://www.postgresql.org/docs/17/release-17.html',
            rendered_content: 'JSON_TABLE support added.',
          },
          {
            title: 'Unsafe Script',
            url: 'javascript:void(0)',
          },
        ],
      },
      {
        type: 'model_output',
        content: [
          {
            type: 'text',
            text: 'Özet bilgi.',
            annotations: [
              {
                type: 'url_citation',
                title: 'Drizzle Docs',
                url: 'https://orm.drizzle.team/docs/overview',
              },
            ],
          },
        ],
      },
    ],
  };

  const { sources, queries } = extractGroundingSourcesFromInteraction(mockInteraction);
  assert.deepEqual(queries, ['PostgreSQL 17 JSON_TABLE', 'Drizzle ORM pooling']);
  assert.equal(sources.length, 2);
  assert.equal(sources[0].domain, 'postgresql.org');
  assert.equal(sources[1].domain, 'orm.drizzle.team');
});

test('extractFullInteractionText concatenates multiple model_output steps', () => {
  const full = extractFullInteractionText({
    output_text: 'tail only',
    steps: [
      { type: 'model_output', content: [{ type: 'text', text: 'Bölüm 1. ' }] },
      { type: 'model_output', content: [{ type: 'text', text: 'Bölüm 2.' }] },
    ],
  });
  assert.equal(full, 'Bölüm 1. Bölüm 2.');
});

test('mergeUniqueSources deduplicates URLs across multi-step searches', () => {
  const merged = mergeUniqueSources([
    [{ title: 'A', url: 'https://example.com/a', domain: 'example.com' }],
    [
      { title: 'A dup', url: 'https://example.com/a', domain: 'example.com' },
      { title: 'B', url: 'https://example.org/b', domain: 'example.org' },
    ],
  ]);
  assert.equal(merged.length, 2);
});

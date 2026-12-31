import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partsOf } from '../engine/extract.js';
import { assertPublic, isPublicAddress, publicLookup } from '../engine/net.js';
import { htmlToText, likeness, locate, markdownToText } from '../engine/text.js';

test('a quote must be on the page, whatever the spacing, case and dashes', () => {
  const page = 'Submissions close\n  1 Jan – 8:00 PM IST.\nTeams of 14 members';
  assert.equal(locate(page, 'submissions close 1 Jan - 8:00 pm IST')?.quote, 'Submissions close\n  1 Jan – 8:00 PM IST');
  assert.equal(locate(page, 'Submissions close 2 Jan'), undefined);
  assert.equal(locate(page, '4 members'), undefined);
});

test('neighbouring elements are not glued together', () => {
  const { text, links } = htmlToText('<title>T</title><style>x{}</style><div><b>Up to ₹20,000</b><span>1st place</span></div><p>Teams<!-- 9 --> of 4</p><a href="/r&amp;b">Rules</a>');
  assert.match(text, /₹20,000 1st place/);
  assert.match(text, /Teams of 4/);
  assert.deepEqual(links, [{ url: '/r&b', text: 'Rules' }]);
});

test('markdown marks go, words and links stay', () => {
  const { text, links } = markdownToText('## Dates\n- **Closes** [1 Jan](https://a.example/x)\n![logo](https://a.example/l.png)');
  assert.equal(text, 'Dates\nCloses 1 Jan');
  assert.equal(links[0]?.url, 'https://a.example/x');
});

test('a long page is cut between lines and nothing is lost', () => {
  const lines = Array.from({ length: 900 }, (_, i) => `Line ${i} with some words in it`);
  const parts = partsOf(lines.join('\n'));
  assert.ok(parts.length > 2);
  for (const line of lines) assert.ok(parts.some((p) => p.includes(line)), line);
});

test('questions in other words are alike', () => {
  assert.ok(likeness('When do submissions close?', 'When does submission close?') > 0.9);
  assert.ok(likeness('When do submissions close?', 'What is the team size?') < 0.2);
});

test('only public addresses are opened', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.1', '172.20.0.1', '100.64.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1', '0.0.0.0']) assert.equal(isPublicAddress(ip), false, ip);
  assert.equal(isPublicAddress('8.8.8.8'), true);
  for (const url of ['http://127.0.0.1/', 'http://[::1]/', 'file:///etc/passwd', 'https://user:pw@example.com/', 'http://8.8.8.8:8080/', 'http://2130706433/']) await assert.rejects(assertPublic(url), url);
});

test('the socket checks each DNS answer, including a name that changes address', async () => {
  const answers = ['8.8.8.8', '10.0.0.2', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1'];
  const lookup = publicLookup(async () => {
    const address = answers.shift()!;
    return [{ address, family: address.includes(':') ? 6 : 4 }];
  });
  const connect = () => new Promise((resolve, reject) => lookup('boats.invalid', {}, (err, address) => err ? reject(err) : resolve(address)));
  assert.equal(await connect(), '8.8.8.8');
  while (answers.length) await assert.rejects(connect(), /public web/);
  await assert.rejects(assertPublic('http://[::ffff:7f00:1]'));
});

test('struck words are not read', () => {
  assert.equal(htmlToText('<p>Closes <del>27 September</del> <s class="x">1 October</s> 5 October</p><p>Small <span style="text-decoration: line-through">$30</span> $20</p>').text.replace(/\s+/g, ' '), 'Closes 5 October Small $20');
  assert.equal(markdownToText('Closes ~~27 September~~ 5 October, about ~5 days').text.replace(/\s+/g, ' '), 'Closes 5 October, about ~5 days');
});

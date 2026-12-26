import AxeBuilder from '@axe-core/playwright';
import { expect, hasHorizontalScroll, test } from './fixtures';

test('local OpenAPI file and keyboard selection produce only selected primitive tool drafts', async ({ page, externalRequests }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto('/learn/openapi-tool-design');
  expect(response?.status()).toBe(200);
  const builder = page.getByRole('region', { name: 'OpenAPI tool design preview' });
  const file = builder.getByLabel('OpenAPI JSON file');
  await expect(file).toBeEnabled();

  const upload = (record: unknown) => ({
    name: 'private-file.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(record)),
  });
  const get = (operationId: string, parameters = []) => ({
    operationId, parameters, responses: { '200': { description: 'private-response' } },
  });
  await file.setInputFiles(upload({
    openapi: '3.1.1', info: { title: 'Private API', version: '1' },
    servers: [{ url: 'https://private-server.invalid' }],
    paths: {
      '/private-path': {
        get: get('list_books', [{ name: 'page', in: 'query', schema: { type: 'integer', example: 'private-example' } }]),
        post: get('create_book'),
      },
      '/second': { get: get('list_authors') },
      '/reference': { $ref: 'https://reference-target.invalid/path.json' },
    },
  }));
  await expect(builder.getByRole('status')).toContainText('2 eligible for preview. 0 selected.');
  await expect(builder.getByText('create_book (POST): not included')).toBeVisible();
  await expect(builder.getByText('Path item is unresolved or invalid; references are never followed.')).toBeVisible();
  const result = builder.getByRole('region', { name: 'Selected candidate tool definitions' });
  await expect(result).toHaveCount(0);
  const listBooks = builder.getByRole('checkbox', { name: 'list_books (GET)' });
  await listBooks.focus();
  await page.keyboard.press('Space');
  await expect(listBooks).toBeChecked();
  await expect(result).toContainText('"name": "list_books"');
  await expect(result).toContainText('"type": "integer"');
  await expect(result).not.toContainText('list_authors');
  await expect(result).not.toContainText('private-example');
  await expect(builder).not.toContainText('private-server.invalid');
  await expect(builder).not.toContainText('reference-target.invalid');
  expect(await hasHorizontalScroll(page)).toBe(false);
  const a11y = await new AxeBuilder({ page }).include('[aria-label="OpenAPI tool design preview"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(a11y.violations.filter(item => item.impact === 'serious' || item.impact === 'critical')).toEqual([]);

  await builder.getByRole('checkbox', { name: 'list_authors (GET)' }).check();
  await expect(result).toContainText('list_authors');
  await listBooks.uncheck();
  await expect(result).not.toContainText('list_books');
  await file.setInputFiles(upload({ openapi: 'private-invalid', paths: {} }));
  await expect(result).toHaveCount(0);
  await expect(builder.getByRole('alert')).toContainText('Choose an OpenAPI 3.0 or 3.1 JSON document');
  await expect(builder.getByRole('alert')).not.toContainText('private-invalid');
  await builder.getByRole('button', { name: 'Load an example' }).click();
  await expect(builder.getByRole('checkbox', { name: 'get_book (GET)' })).toBeVisible();
  await expect(result).toHaveCount(0);
  await builder.getByRole('button', { name: 'Clear' }).click();
  await expect(builder.getByRole('checkbox')).toHaveCount(0);
  expect(externalRequests).toEqual([]);
});

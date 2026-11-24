import { escapeHtml, renderTemplate } from './templates';

describe('notification templates', () => {
  it('substitutes simple and dotted placeholders', () => {
    expect(renderTemplate('Hi {{ name }}, step {{step.name}}', { name: 'Ann', step: { name: 'Finance' } })).toBe('Hi Ann, step Finance');
  });
  it('renders unknown or null placeholders as empty and never evaluates expressions', () => {
    expect(renderTemplate('[{{missing}}][{{nul}}][{{constructor}}]', { nul: null })).toBe('[][][]');
    expect(renderTemplate('{{ 1+1 }} {{name.length}}', { name: 'Ann' })).toBe('{{ 1+1 }} ');
  });
  it('does not re-expand substituted values', () => {
    expect(renderTemplate('{{a}}', { a: '{{b}}', b: 'SECRET' })).toBe('{{b}}');
  });
  it('escapes HTML for the email body', () => {
    expect(escapeHtml('<img src=x onerror="a()"> & \'q\'')).toBe('&lt;img src=x onerror=&quot;a()&quot;&gt; &amp; &#39;q&#39;');
  });
});

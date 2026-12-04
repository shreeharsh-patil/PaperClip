// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import MathBatchTool from './MathBatchTool';
import manifest from './tools.json';

afterEach(cleanup);

describe('calculator forms', () => {
  it.each(manifest.map(row => [row.id]))('generates a visible result on %s', async toolId => {
    const user = userEvent.setup();
    render(<MathBatchTool toolId={toolId} />);
    await user.click(screen.getByRole('button', { name: 'Calculate' }));
    expect(document.querySelector('dl dd')?.textContent).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('announces invalid user input and clears stale results on edit and reset', async () => {
    const user = userEvent.setup();
    render(<MathBatchTool toolId="fraction-calculator" />);
    await user.click(screen.getByRole('button', {name: 'Calculate'}));
    expect(screen.getByText('17/12')).toBeTruthy();
    const denominator = screen.getByLabelText('First denominator');
    await user.clear(denominator);
    await user.type(denominator, '0');
    expect(screen.queryByText('17/12')).toBeNull();
    await user.click(screen.getByRole('button', {name: 'Calculate'}));
    expect(screen.getByRole('alert').textContent).toContain('denominator cannot be zero');
    await user.click(screen.getByRole('button', {name: 'Reset'}));
    expect(screen.queryByRole('alert')).toBeNull();
    expect((denominator as HTMLInputElement).value).toBe('3');
  });
});

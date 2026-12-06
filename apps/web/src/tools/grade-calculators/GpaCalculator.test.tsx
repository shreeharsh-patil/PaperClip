// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import GpaCalculator from './GpaCalculator';

describe('GPA and CGPA workspaces', () => {
  it('calculates weighted semester results and clears stale results after an edit', async () => {
    const user = userEvent.setup();
    const view = render(<GpaCalculator toolId="cgpa-calculator" />);
    try {
      await user.selectOptions(screen.getByLabelText('Grading scale'), '4');
      for (const [semester, points, credits] of [[1, '3.6', '20'], [2, '3.2', '10.5']]) {
        const group = within(screen.getByRole('group', { name: 'Semester ' + semester }));
        await user.type(group.getByRole('textbox', { name: 'Semester GPA' }), String(points));
        await user.type(group.getByRole('textbox', { name: 'Credits' }), String(credits));
      }
      await user.click(screen.getByRole('button', { name: 'Calculate CGPA' }));
      const result = within(screen.getByRole('region', { name: 'Calculation result' }));
      expect(result.getByText('3.46 / 4')).toBeTruthy();
      await user.click(screen.getByRole('button', { name: 'Remove semester 2' }));
      expect(result.queryByText('3.46 / 4')).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Calculate CGPA' }));
      expect(result.getByText('3.60 / 4')).toBeTruthy();
    } finally {
      view.unmount();
    }
  });

  it('identifies incomplete rows instead of returning an ordinary GPA result', async () => {
    const user = userEvent.setup();
    const view = render(<GpaCalculator toolId="gpa-calculator" />);
    try {
      const course = within(screen.getByRole('group', { name: 'Course 1' }));
      await user.type(course.getByRole('textbox', { name: 'Grade points' }), '8');
      await user.click(screen.getByRole('button', { name: 'Calculate GPA' }));
      expect(screen.getByRole('alert').textContent).toContain('Row 1: enter positive credits');
      await user.click(screen.getByRole('button', { name: 'Add course' }));
      expect(screen.getByRole('group', { name: 'Course 4' })).toBeTruthy();
    } finally {
      view.unmount();
    }
  });
});

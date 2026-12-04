// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MoreUtilitiesTool from './MoreUtilitiesTool';
import manifest from './tools.json';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('utility interfaces', () => {
  it.each(manifest.map(tool => tool.id))('renders %s', toolId => {
    const {container} = render(<MoreUtilitiesTool toolId={toolId} />);
    expect(container.querySelector('label, button')).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('finishes the countdown and announces completion', () => {
    vi.useFakeTimers({toFake: ['setInterval','clearInterval','performance']});
    render(<MoreUtilitiesTool toolId="timer" />);
    fireEvent.change(screen.getByLabelText('Minutes'), {target:{value:'0'}});
    fireEvent.change(screen.getByLabelText('Seconds'), {target:{value:'1'}});
    fireEvent.click(screen.getByRole('button',{name:'Start'}));
    act(() => { vi.advanceTimersByTime(1100); });
    expect(screen.getByRole('timer').textContent).toBe('00:00:00');
    expect(screen.getByRole('status').textContent).toBe('Time is up.');
  });
  it('records a stopwatch lap and pauses without accumulating additional time', () => {
    vi.useFakeTimers({toFake: ['setInterval','clearInterval','performance']});
    render(<MoreUtilitiesTool toolId="stopwatch" />);
    fireEvent.click(screen.getByRole('button',{name:'Start'}));
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.click(screen.getByRole('button',{name:'Lap'}));
    expect(screen.getByRole('list',{name:'Recorded laps'}).textContent).toContain('00:00:00.50');
    fireEvent.click(screen.getByRole('button',{name:'Pause'}));
    act(() => { vi.advanceTimersByTime(1500); });
    expect(screen.getByRole('timer').textContent).toBe('00:00:00.50');
  });
  it('requires a user action to open the audio output and closes it on stop', async () => {
    const close = vi.fn(async () => {});
    const resume = vi.fn(async () => {});
    const pulse = vi.fn();
    vi.stubGlobal('AudioContext', class {
      currentTime = 0;
      state = 'running';
      destination = {};
      resume = resume;
      close = close;
      createOscillator() { return { frequency: { value: 0 }, start:pulse, stop:vi.fn(), connect:(node:unknown)=>node }; }
      createGain() { return { gain: {setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn()}, connect:vi.fn() }; }
    });
    render(<MoreUtilitiesTool toolId="metronome" />);
    expect(resume).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Start metronome'}));
    await screen.findByRole('button',{name:'Stop metronome'});
    expect(pulse).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button',{name:'Stop metronome'}));
    expect(close).toHaveBeenCalledOnce();
  });
});

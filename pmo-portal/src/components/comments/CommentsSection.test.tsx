import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { CommentsSection } from './CommentsSection';
import { CommentComposer } from './CommentComposer';

const list = vi.fn();
const create = vi.fn();
const archive = vi.fn();
vi.mock('@/src/lib/db/comments', () => ({
  listComments: (...a: unknown[]) => list(...a),
  createComment: (...a: unknown[]) => create(...a),
  archiveComment: (...a: unknown[]) => archive(...a),
}));
const viewer = vi.hoisted(() => ({ id: 'me', org_id: 'o1' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { ...viewer } }) }));
vi.mock('@/src/hooks/useTasks', () => ({
  useAssignableProfiles: () => ({
    data: [
      { id: 'me', full_name: 'Me Myself', status: 'active' },
      { id: 'p2', full_name: 'Peer Person', status: 'active' },
      { id: 'ann', full_name: 'Ann', status: 'active' },
      { id: 'anna', full_name: 'Anna', status: 'active' },
      { id: 'ann1', full_name: 'Ann Smith', status: 'active' },
      { id: 'ann2', full_name: 'Ann Smith', status: 'active' },
      ...Array.from({ length: 21 }, (_, i) => ({
        id: `z${i + 1}`,
        full_name: `Zed${String(i + 1).padStart(2, '0')}`,
        status: 'active',
      })),
    ],
  }),
}));

const mine = { id: 'c1', author_id: 'me', body: 'My note', created_at: new Date().toISOString(), author: { id: 'me', full_name: 'Me Myself' } };
const theirs = { id: 'c2', author_id: 'p2', body: 'Their note', created_at: new Date().toISOString(), author: { id: 'p2', full_name: 'Peer Person' } };

const RouteProbe = () => <output data-testid="route-path">{useLocation().pathname}</output>;

function renderIt() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/projects/proj1']}>
        <RouteProbe />
        <Link to="/next">Next page</Link>
        <CommentsSection entityType="project" entityId="proj1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CommentsSection', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    list.mockReset().mockResolvedValue([mine, theirs]);
    create.mockReset().mockResolvedValue(undefined);
    archive.mockReset().mockResolvedValue(undefined);
    viewer.id = 'me';
    viewer.org_id = 'o1';
  });

  it('retries the comments read without losing or posting a draft in the active drawer', async () => {
    list.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter>
      <CommentsSection entityType="project" entityId="proj1" firstContent />
    </MemoryRouter></QueryClientProvider>);
    const comments = screen.getByTestId('comments-section');
    expect(comments).toHaveAttribute('data-first-content', 'pending');
    await userEvent.type(screen.getByRole('textbox'), 'Before handover');
    expect(comments).toHaveAttribute('data-first-content', 'error');
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('No comments yet.')).toBeVisible();
    expect(comments).toHaveAttribute('data-first-content', 'ready');
    expect(screen.getByRole('textbox')).toHaveValue('Before handover');
    expect(create).not.toHaveBeenCalled();
  });

  it('can keep the conversation and composer in separate activity card regions', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter><CommentsSection entityType="project" entityId="proj1" hideComposer /><footer><CommentComposer entityType="project" entityId="proj1" /></footer></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText('My note')).toBeInTheDocument();
    expect(within(screen.getByTestId('comments-section')).queryByRole('textbox')).toBeNull();
    await userEvent.type(screen.getByRole('textbox'), 'A new note');
    await userEvent.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith({ entityType: 'project', entityId: 'proj1', body: 'A new note', mentions: [] }));
  });

  it('AC-CMT-001 shows each comment with its author and body, oldest first', async () => {
    renderIt();
    const items = await screen.findAllByTestId('comment-item');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Me Myself');
    expect(items[0]).toHaveTextContent('My note');
    expect(items[1]).toHaveTextContent('Peer Person');
  });

  it('AC-CMT-001 posts a comment on the record and clears the box', async () => {
    const user = userEvent.setup();
    renderIt();
    await screen.findAllByTestId('comment-item');
    await user.type(screen.getByRole('textbox'), 'Is the scope final?');
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({ entityType: 'project', entityId: 'proj1', body: 'Is the scope final?', mentions: [] }),
    );
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue(''));
  });

  it('CMP-009: leaving a comment draft asks first, and Stay keeps text and its picked mention', async () => {
    const user = userEvent.setup();
    renderIt();
    await screen.findAllByTestId('comment-item');
    const draft = screen.getByRole('textbox');
    await user.type(draft, 'Please check with @Pee');
    await user.click(await screen.findByRole('option', { name: 'Peer Person' }));

    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    await user.click(screen.getByRole('link', { name: 'Next page' }));
    const leavePrompt = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await user.click(within(leavePrompt).getByRole('button', { name: 'Keep editing' }));

    expect(screen.getByTestId('route-path')).toHaveTextContent('/projects/proj1');
    expect(screen.getByRole('textbox')).toHaveValue('Please check with @Peer Person ');
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith({
      entityType: 'project', entityId: 'proj1', body: 'Please check with @Peer Person ', mentions: ['p2'],
    }));
  });

  it('AC-CMT-002 @ picks an org member and sends their id as a mention', async () => {
    const user = userEvent.setup();
    renderIt();
    await screen.findAllByTestId('comment-item');
    await user.type(screen.getByRole('textbox'), 'hi @Pee');
    await user.click(await screen.findByRole('option', { name: 'Peer Person' }));
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(expect.objectContaining({ body: 'hi @Peer Person ', mentions: ['p2'] })),
    );
  });

  it('#2044 the keyboard moves through the mention list and Enter picks, with the focus kept in the comment', async () => {
    const user = userEvent.setup();
    renderIt();
    await screen.findAllByTestId('comment-item');
    const box = screen.getByRole('textbox', { name: 'Add a comment' });
    await user.type(box, 'hi @Ann');
    const options = within(await screen.findByRole('listbox', { name: 'Mention a colleague' })).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Ann', 'Anna', 'Ann Smith', 'Ann Smith']);
    expect(within(options[0]).queryByRole('button')).not.toBeInTheDocument();
    expect(box).not.toHaveAttribute('aria-activedescendant');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute('aria-activedescendant', options[1].id);
    expect(options[1]).toHaveAttribute('data-highlighted');
    await user.keyboard('{Enter}');
    expect(box).toHaveValue('hi @Anna ');
    expect(box).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ body: 'hi @Anna ', mentions: ['anna'] })));
  });

  it('#2044 Escape closes only the mention list and keeps the words; more typing offers it again', async () => {
    const user = userEvent.setup();
    const outerEscape = vi.fn();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') outerEscape(); };
    document.addEventListener('keydown', onKey);
    renderIt();
    await screen.findAllByTestId('comment-item');
    const box = screen.getByRole('textbox');
    await user.type(box, 'hi @Pe');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(box).toHaveValue('hi @Pe');
    expect(box).toHaveFocus();
    expect(outerEscape).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(outerEscape).toHaveBeenCalledTimes(1);
    expect(box).toHaveValue('hi @Pe');
    await user.keyboard('e');
    expect(await screen.findByRole('option', { name: 'Peer Person' })).toBeInTheDocument();
    document.removeEventListener('keydown', onKey);
  });

  it('#2044 the comment box keeps its own Home, End, arrow and Enter keys', async () => {
    const user = userEvent.setup();
    renderIt();
    await screen.findAllByTestId('comment-item');
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    await user.type(box, 'one{Enter}two');
    expect(box).toHaveValue('one\ntwo');
    for (const key of ['Home', 'End', 'ArrowUp', 'ArrowDown']) {
      expect(fireEvent.keyDown(box, { key }), key).toBe(true);
    }
    // With the list open but nothing highlighted, Enter still starts a new line.
    await user.type(box, ' @Pee');
    await screen.findByRole('listbox');
    for (const key of ['Home', 'End', 'Enter']) expect(fireEvent.keyDown(box, { key }), key).toBe(true);
  });

  it('#2044 a screen reader hears who can be mentioned', async () => {
    const user = userEvent.setup();
    renderIt();
    await screen.findAllByTestId('comment-item');
    await user.type(screen.getByRole('textbox'), '@Pee');
    const said = await screen.findByText('Mention a colleague: Peer Person');
    expect(said).toHaveAttribute('aria-live', 'polite');
    await user.keyboard('{Escape}');
    expect(said).toBeEmptyDOMElement();
  });

  it('AC-CMT-002 stops mentioning a colleague once their mention text is deleted, even with a longer name still present', async () => {
    const user = userEvent.setup();
    renderIt();
    await screen.findAllByTestId('comment-item');
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    await user.type(box, 'hi @Ann');
    await user.click(await screen.findByRole('option', { name: 'Ann' }));
    await user.type(box, ' and @Anna');
    await user.click(await screen.findByRole('option', { name: 'Anna' }));
    // Draft is now "hi @Ann  and @Anna "; remove Ann's mention plus its space. Her name is a
    // prefix of Anna's, so substring matching would keep her wrongly mentioned via "@Anna".
    box.focus();
    box.setSelectionRange(3, 8);
    await user.keyboard('{Delete}');
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(expect.objectContaining({ mentions: ['anna'] })),
    );
  });

  it('AC-CMT-002 distinguishes colleagues with identical names: only the picked one is mentioned', async () => {
    const user = userEvent.setup();
    renderIt();
    await screen.findAllByTestId('comment-item');
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    await user.type(box, '@Ann');
    const smiths = await screen.findAllByRole('option', { name: 'Ann Smith' });
    await user.click(smiths[0]);
    // Remove the first colleague's mention entirely, then mention the second one.
    box.focus();
    box.setSelectionRange(0, 11);
    await user.keyboard('{Delete}');
    await user.type(box, 'ping @Ann');
    await user.click((await screen.findAllByRole('option', { name: 'Ann Smith' }))[1]);
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ body: 'ping @Ann Smith ', mentions: ['ann2'] }),
      ),
    );
  });

  it('AC-CMT-002 keeps a mention when the author edits text before it', async () => {
    const user = userEvent.setup();
    renderIt();
    await screen.findAllByTestId('comment-item');
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    await user.type(box, '@Pee');
    await user.click(await screen.findByRole('option', { name: 'Peer Person' }));
    // Edit before the mention (as a paste would): the mention's span shifts but must survive.
    fireEvent.change(box, { target: { value: 'Meeting notes: @Peer Person ' } });
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ body: 'Meeting notes: @Peer Person ', mentions: ['p2'] }),
      ),
    );
  });

  it('AC-CMT-001 only the author gets a delete control, and it confirms first', async () => {
    const user = userEvent.setup();
    renderIt();
    await screen.findAllByTestId('comment-item');
    const del = screen.getAllByRole('button', { name: /^Delete/ });
    expect(del).toHaveLength(1);
    await user.click(del[0]);
    expect(archive).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(archive.mock.calls[0][0]).toBe('c1'));
  });

  it('#2085 each Delete button names its comment', async () => {
    const at = '2026-05-15T03:00:00Z';
    list.mockResolvedValue([{ ...mine, created_at: at }, { ...mine, id: 'c3', body: 'Second note', created_at: at }]);
    renderIt();
    expect(await screen.findByRole('button', { name: /^Delete: My note, .*15/ })).toHaveTextContent(/^Delete$/);
    expect(screen.getByRole('button', { name: /^Delete: Second note, .*15/ })).toBeInTheDocument();
  });

  it('AC-CMT-001 blocks posting a blank comment', async () => {
    renderIt();
    await screen.findAllByTestId('comment-item');
    expect(screen.getByRole('button', { name: 'Post comment' })).toBeDisabled();
  });

  it('AC-CMT-002 stops offering mentions after 20 and says why', async () => {
    const user = userEvent.setup();
    renderIt();
    await screen.findAllByTestId('comment-item');
    const box = screen.getByRole('textbox');
    for (let i = 1; i <= 20; i++) {
      await user.type(box, `@Zed${String(i).padStart(2, '0')}`);
      await user.click(await screen.findByRole('option', { name: `Zed${String(i).padStart(2, '0')}` }));
    }
    expect(screen.getByText('You can mention at most 20 colleagues in one comment.')).toBeInTheDocument();
    await user.type(box, '@Zed21');
    expect(screen.queryByRole('option', { name: 'Zed21' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][0].mentions).toHaveLength(20);
  });
  describe('a failed re-read of the same view (#3546 review)', () => {
    function mount(entityId = 'proj1') {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const ui = (id: string) => (
        <QueryClientProvider client={qc}><MemoryRouter><CommentsSection entityType="project" entityId={id} /></MemoryRouter></QueryClientProvider>
      );
      const view = render(ui(entityId));
      return {
        qc,
        reread: () => act(async () => { await qc.invalidateQueries({ queryKey: ['comments'] }); }),
        show: (id: string) => view.rerender(ui(id)),
      };
    }

    it('keeps the comments, the draft and the focus, and offers a retry that only reads', async () => {
      const { reread } = mount();
      expect(await screen.findByText('Their note')).toBeVisible();
      const box = screen.getByRole('textbox');
      await userEvent.type(box, 'Half a thought');
      list.mockRejectedValueOnce(new Error('Failed to fetch'));
      await reread();
      const retry = await screen.findByRole('button', { name: /retry/i });
      expect(screen.getByText('My note')).toBeVisible();
      expect(screen.getByText('Their note')).toBeVisible();
      expect(box).toHaveValue('Half a thought');
      expect(box).toHaveFocus();
      await userEvent.click(retry);
      await waitFor(() => expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument());
      expect(list).toHaveBeenCalledTimes(3);
      expect(screen.getByText('Their note')).toBeVisible();
      expect(box).toHaveValue('Half a thought');
      expect(create).not.toHaveBeenCalled();
    });

    it('says Updating quietly while a background read runs, with the comments still shown', async () => {
      const { qc } = mount();
      await screen.findByText('Their note');
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      let finish: (rows: unknown[]) => void = () => undefined;
      list.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
      const reading = qc.invalidateQueries({ queryKey: ['comments'] });
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Updating…'));
      expect(screen.getAllByRole('status')).toHaveLength(1);
      expect(screen.getByText('Their note')).toBeVisible();
      await act(async () => { finish([mine, theirs]); await reading; });
      await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement());
    });

    it('a permission denial removes the comments it can no longer vouch for', async () => {
      const { reread } = mount();
      await screen.findByText('Their note');
      list.mockRejectedValueOnce(Object.assign(new Error('permission denied for table comments'), { code: '42501' }));
      await reread();
      await screen.findByRole('button', { name: /retry/i });
      expect(screen.queryByText('Their note')).not.toBeInTheDocument();
      expect(screen.queryByText('My note')).not.toBeInTheDocument();
    });

    it('does not keep comments after an unclassified read failure', async () => {
      const { reread } = mount();
      await screen.findByText('Their note');
      list.mockRejectedValueOnce(new Error('request failed for an unknown reason'));
      await reread();
      await screen.findByRole('button', { name: /retry/i });
      expect(screen.queryByText('Their note')).not.toBeInTheDocument();
      expect(screen.queryByText('My note')).not.toBeInTheDocument();
    });

    it('a different viewer never sees comments kept from the earlier viewer', async () => {
      const { reread, show } = mount();
      await screen.findByText('Their note');
      viewer.id = 'p2';
      show('proj1');
      list.mockRejectedValueOnce(new Error('Failed to fetch'));
      await reread();
      await screen.findByRole('button', { name: /retry/i });
      expect(screen.queryByText('Their note')).not.toBeInTheDocument();
    });

    it('a different record never shows the earlier record\'s comments', async () => {
      const { show } = mount();
      await screen.findByText('Their note');
      list.mockRejectedValueOnce(new Error('Failed to fetch'));
      show('proj2');
      await screen.findByRole('button', { name: /retry/i });
      expect(screen.queryByText('Their note')).not.toBeInTheDocument();
    });

    it('does not announce a disabled comments placeholder as busy', () => {
      vi.useFakeTimers();
      viewer.org_id = '';
      renderIt();
      expect(list).not.toHaveBeenCalled();
      expect(screen.getByTestId('liststate-loading')).toHaveAttribute('aria-busy', 'false');
      expect(vi.getTimerCount()).toBe(0);
    });

    it('starts a fresh slow wait when a different comments read replaces a pending one', async () => {
      vi.useFakeTimers();
      let finishFirst: (rows: unknown[]) => void = () => undefined;
      let finishSecond: (rows: unknown[]) => void = () => undefined;
      list.mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }))
        .mockImplementationOnce(() => new Promise((resolve) => { finishSecond = resolve; }));
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const ui = (id: string) => <QueryClientProvider client={qc}><MemoryRouter><CommentsSection entityType="project" entityId={id} /></MemoryRouter></QueryClientProvider>;
      const view = render(ui('proj1'));
      const slow = 'Still loading Comments…'; // the approved slow line names its section
      await act(async () => { vi.advanceTimersByTime(4_999); });
      view.rerender(ui('proj2'));
      await act(async () => { await Promise.resolve(); });
      expect(list).toHaveBeenCalledTimes(2);
      expect(screen.queryAllByText(slow)).toHaveLength(0);
      await act(async () => { vi.advanceTimersByTime(1); });
      expect(screen.queryAllByText(slow)).toHaveLength(0);
      await act(async () => { vi.advanceTimersByTime(4_999); });
      expect(screen.getAllByText(slow)).toHaveLength(2);
      await act(async () => { finishFirst([mine]); finishSecond([theirs]); });
    });
  });

  describe('a new viewer or record', () => {
    function mount(entityId = 'proj1') {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const ui = (id: string) => (
        <QueryClientProvider client={qc}><MemoryRouter><CommentsSection entityType="project" entityId={id} /></MemoryRouter></QueryClientProvider>
      );
      const view = render(ui(entityId));
      return { qc, show: (id: string) => view.rerender(ui(id)) };
    }

    it('a new viewer never sees the earlier viewer\'s cached comments, even before its own read returns', async () => {
      const { show } = mount();
      expect(await screen.findByText('Their note')).toBeVisible();
      viewer.id = 'p2';
      let finish: (rows: unknown[]) => void = () => undefined;
      list.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
      show('proj1');
      // Nothing failed, so there is no retry to explain the absence: the earlier viewer's answer is simply unusable here.
      expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
      expect(screen.queryByText('Their note')).not.toBeInTheDocument();
      expect(screen.queryByText('My note')).not.toBeInTheDocument();
      await act(async () => { finish([theirs]); });
      expect(await screen.findByText('Their note')).toBeVisible();
      expect(screen.queryByText('My note')).not.toBeInTheDocument();
    });

    it('binds the answer to the new viewer when both reads land on the same millisecond', async () => {
      const now = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
      const { show } = mount();
      expect(await screen.findByText('My note')).toBeVisible();
      viewer.id = 'p2';
      list.mockResolvedValueOnce([theirs]);
      show('proj1');
      expect(await screen.findByText('Their note')).toBeVisible();
      expect(screen.queryByText('My note')).not.toBeInTheDocument();
      now.mockRestore();
    });

    it('a record switch clears a typed draft and the mention picked for the earlier record', async () => {
      const user = userEvent.setup();
      const { show } = mount();
      await screen.findAllByTestId('comment-item');
      const box = screen.getByRole('textbox');
      await user.type(box, 'Scope note for @Pee');
      await user.click(await screen.findByRole('option', { name: 'Peer Person' }));
      expect(box).toHaveValue('Scope note for @Peer Person ');
      list.mockResolvedValueOnce([theirs]);
      show('proj2');
      expect(screen.getByRole('textbox')).toHaveValue('');
      expect(screen.getByRole('button', { name: 'Post comment' })).toBeDisabled();
      await user.type(screen.getByRole('textbox'), 'New record note');
      await user.click(screen.getByRole('button', { name: 'Post comment' }));
      await waitFor(() => expect(create).toHaveBeenCalledWith({ entityType: 'project', entityId: 'proj2', body: 'New record note', mentions: [] }));
    });

    it('closes a pending delete confirmation on a record switch', async () => {
      const { show } = mount();
      await userEvent.click(await screen.findByRole('button', { name: /^Delete: / }));
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      show('proj2');
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    });

    it('a new viewer starts with an empty composer', async () => {
      const user = userEvent.setup();
      const { show } = mount();
      await screen.findAllByTestId('comment-item');
      await user.type(screen.getByRole('textbox'), 'Draft for me only');
      viewer.id = 'p2';
      show('proj1');
      expect(screen.getByRole('textbox')).toHaveValue('');
      expect(screen.getByRole('button', { name: 'Post comment' })).toBeDisabled();
    });
  });
});

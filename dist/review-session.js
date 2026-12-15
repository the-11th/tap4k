// Bind the preview to one difficulty. A redraw can rebuild the lane index
// without changing the notes, so use the chart data itself as the guard.
function fingerprint(p) {
  return JSON.stringify([p.notes, p.points]);
}

export function reviewSession({ project, current, replace, undo, save, restore, report }) {
  const key = project.libraryKey;
  let expected = fingerprint(project),
    receipt = null,
    failure = null;
  const isCurrent = () => current() && project.libraryKey === key;
  function check() {
    if (!isCurrent() || fingerprint(project) !== expected)
      throw Error('This difficulty changed. Reopen Beatmap review and send the request again.');
  }
  return {
    isCurrent,
    apply(notes) {
      check();
      const old = new Map(project.notes.map((n) => [n.id, n]));
      const changed = notes.filter((n) => {
        const before = old.get(n.id);
        return !before || n.t !== before.t || n.lane !== before.lane || n.end !== before.end;
      });
      if (!changed.length) throw Error('These edits make no change to the chart.');
      const target = fingerprint({ notes, points: project.points });
      replace(structuredClone(notes));
      expected = target;
      check();
      failure = null;
      receipt = { ids: new Set(changed.map((n) => n.id)), saved: false };
    },
    undoEdit() {
      check();
      undo();
      expected = fingerprint(project);
      failure = null;
      receipt = { ids: new Set(), saved: false };
    },
    async save() {
      try {
        check();
        await save();
        const stored = await restore(key);
        const p = stored?.chart?.p;
        if (!p || p.libraryKey !== key || fingerprint(p) !== expected)
          throw Error('Could not verify the saved notes for this difficulty.');
        check();
        receipt.saved = true;
      } catch (error) {
        failure = error.message;
        throw error;
      }
    },
    onClose() {
      if (!isCurrent() || !receipt) return;
      const matched = fingerprint(project) === expected;
      if (!receipt.saved || !matched) {
        report(null, failure || 'Review save could not be confirmed. Retry Save & return.');
        return;
      }
      report(receipt.ids);
    },
  };
}

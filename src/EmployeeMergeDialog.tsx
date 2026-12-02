import { useEffect, useRef, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import EmployeePicker from './EmployeePicker';
import { mergeEmployees } from './employeeMerge';
import { sameEmployee } from './employeeIdentity';
import type { State } from './domain';

export default function EmployeeMergeDialog({
  state,
  busy,
  save,
  onClose,
}: {
  state: State;
  busy: boolean;
  save: (next: State) => Promise<unknown>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [profile, setProfile] = useState('source');
  const [manual, setManual] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState<State | null>(null);
  const [saving, setSaving] = useState(false);
  const locked = busy || saving;
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const selected = state.employees.find((e) => e.code === (profile === 'source' ? source : target));
  const affected = (code: string) =>
    sameEmployee(state, code, source) || sameEmployee(state, code, target);
  function prepare() {
    return mergeEmployees(
      state,
      source,
      target,
      profile === 'source' ? source : target,
      reason,
      manual,
    );
  }
  return (
    <dialog
      ref={dialog}
      className="modal employee-merge-dialog"
      aria-labelledby="merge-title"
      onCancel={(e) => {
        if (locked) e.preventDefault();
      }}
      onClose={onClose}
    >
      <div className="modal-heading">
        <h2 id="merge-title">Merge employee records</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close merge dialog"
          disabled={locked}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      <p>
        Combine two profiles for the same person. The current code will receive future attendance
        imports; the previous code stays linked.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError('');
          try {
            if (!review) {
              setReview(prepare());
              return;
            }
            if (locked) return;
            setSaving(true);
            await save(prepare());
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          } finally {
            setSaving(false);
          }
        }}
      >
        {!review ? (
          <>
            <div className="merge-profile-grid">
              <EmployeePicker
                employees={state.employees.filter((e) => e.code !== target)}
                value={source}
                onChange={setSource}
                disabled={locked}
                allowAll={false}
                label="Previous profile"
                ariaLabel="Select previous employee"
                placeholder="Search previous employee"
              />
              <EmployeePicker
                employees={state.employees.filter((e) => e.code !== source)}
                value={target}
                onChange={setTarget}
                disabled={locked}
                allowAll={false}
                label="Current profile"
                ariaLabel="Select current employee"
                placeholder="Search current employee"
              />
            </div>
            <label>
              Profile details to keep
              <select
                value={profile}
                onChange={(e) => setProfile(e.target.value)}
                disabled={locked}
              >
                <option value="source">Previous profile</option>
                <option value="target">Current profile</option>
              </select>
            </label>
            <p className="merge-help">
              Keeps the selected name, bank type and employment status. Wage histories and document
              checklists are combined; conflicts must be resolved first.
            </p>
            <label>
              Attendance source
              <select
                value={manual ? 'manual' : 'import'}
                onChange={(e) => setManual(e.target.value === 'manual')}
                disabled={locked}
              >
                <option value="import">Attendance reports</option>
                <option value="manual">Manual attendance only</option>
              </select>
            </label>
            <label>
              Reason for merging
              <textarea
                required
                value={reason}
                disabled={locked}
                onChange={(e) => setReason(e.target.value)}
                placeholder="For example: the employee received a new attendance code"
              />
            </label>
          </>
        ) : (
          <>
            <div className="merge-code-summary">
              <span>{source}</span>
              <ArrowRight size={18} />
              <strong>{target}</strong>
            </div>
            <div className="merge-review">
              <h3>{selected?.name}</h3>
              <p>
                Bank type: {selected?.bankType ?? 'NONE'} ·{' '}
                {selected?.active ? 'Active' : 'Inactive'} ·{' '}
                {manual ? 'Manual attendance' : 'Attendance reports'}
              </p>
              <dl>
                <div>
                  <dt>Attendance days after merge</dt>
                  <dd>{review.attendance.filter((a) => a.code === target).length}</dd>
                </div>
                <div>
                  <dt>Approved payroll months preserved</dt>
                  <dd>{state.runs.filter((r) => r.lines.some((l) => affected(l.code))).length}</dd>
                </div>
                <div>
                  <dt>Payment records preserved</dt>
                  <dd>{state.payments.filter((p) => affected(p.code)).length}</dd>
                </div>
                <div>
                  <dt>Documents linked</dt>
                  <dd>
                    {
                      state.files.filter(
                        (f) => affected(f.code) && !state.fileDeletions?.some((d) => d.id === f.id),
                      ).length
                    }
                  </dd>
                </div>
                <div>
                  <dt>Advances linked</dt>
                  <dd>{(state.advances ?? []).filter((a) => affected(a.code)).length}</dd>
                </div>
              </dl>
            </div>
            <p>
              Existing payroll approvals, payments and Drive files remain intact. Review attendance
              coverage and any payroll revision after merging. Future imports under either code will
              use {target}.
            </p>
            <p>Reason: {reason}</p>
            <p className="merge-help">
              There is no automatic undo. Previous profiles are retained for audit.
            </p>
            <label className="checkbox">
              <input type="checkbox" required disabled={locked} /> I confirm both profiles belong to
              the same person and have reviewed the details.
            </label>
          </>
        )}
        {error && (
          <div className="message error" role="alert">
            {error}
          </div>
        )}
        <div className="merge-actions">
          <button
            type="button"
            className="secondary"
            disabled={locked}
            onClick={() => (review ? setReview(null) : onClose())}
          >
            {review ? 'Back' : 'Cancel'}
          </button>
          <button className="primary" disabled={locked || !source || !target}>
            {saving ? 'Merging…' : review ? 'Merge employee records' : 'Review merge'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

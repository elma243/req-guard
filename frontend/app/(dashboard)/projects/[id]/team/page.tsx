"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import TagInput from "@/components/TagInput";
import {
  ErrorBanner,
  Label,
  PageHeader,
  cardClass,
  errorText,
  inputClass,
  primaryButton,
  secondaryButton,
  tableClass,
  tbodyClass,
  tdClass,
  thClass,
  theadClass,
  trClass,
} from "@/components/ui";
import {
  ROLES,
  addMember,
  deleteMember,
  getProject,
  listTeam,
  updateMember,
  type Project,
  type TeamMember,
  type TeamMemberInput,
} from "@/lib/api";

const EMPTY: TeamMemberInput = { name: "", email: "", skills: [], role: "developer" };

export default function TeamPage() {
  const { id } = useParams<{ id: string }>();
  const [project, setProject] = useState<Project | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState<TeamMemberInput>(EMPTY);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([getProject(id), listTeam(id)])
      .then(([p, team]) => {
        setProject(p);
        setMembers(team);
      })
      .catch((err) => setLoadError(errorText(err)));
  }, [id]);

  function resetForm() {
    setForm(EMPTY);
    setEditingId(null);
    setFormError("");
  }

  function startEdit(m: TeamMember) {
    setForm({ name: m.name, email: m.email, skills: m.skills, role: m.role });
    setEditingId(m.id);
    setFormError("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim()) {
      setFormError("Name and email are required.");
      return;
    }
    setSaving(true);
    setFormError("");
    const data = { ...form, name: form.name.trim(), email: form.email.trim() };
    try {
      if (editingId === null) {
        const member = await addMember(id, data);
        setMembers((list) => [...list, member]);
      } else {
        const member = await updateMember(id, editingId, data);
        setMembers((list) => list.map((m) => (m.id === member.id ? member : m)));
      }
      resetForm();
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(m: TeamMember) {
    if (!confirm(`Remove ${m.name} from the team?`)) return;
    try {
      await deleteMember(id, m.id);
      setMembers((list) => list.filter((x) => x.id !== m.id));
      if (editingId === m.id) resetForm();
    } catch (err) {
      setFormError(errorText(err));
    }
  }

  if (loadError) {
    return (
      <div className="max-w-3xl space-y-4">
        <ErrorBanner message={loadError} />
        <Link href="/projects" className="text-sm font-medium text-stage hover:underline">
          ← Back to projects
        </Link>
      </div>
    );
  }
  if (!project) return <p className="text-sm text-ink-2">Loading team...</p>;

  return (
    <>
      <PageHeader
        crumbs={["Projects", project.name, "Team"]}
        title="Team"
        description="People working on this project. Skills are used later to suggest who should get each task."
        actions={
          <Link href={`/projects/${id}`} className={secondaryButton}>
            ← {project.name}
          </Link>
        }
      />
      <div className="max-w-5xl">
        <form onSubmit={handleSubmit} className={`${cardClass} space-y-4 p-6`}>
          <h2 className="text-base font-semibold text-ink">{editingId === null ? "Add member" : "Edit member"}</h2>
          <div className="grid gap-4 sm:grid-cols-[1fr_1fr_10rem]">
            <div>
              <Label htmlFor="member-name">Name</Label>
              <input
                id="member-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                maxLength={100}
                className={inputClass}
              />
            </div>
            <div>
              <Label htmlFor="member-email">Email</Label>
              <input
                id="member-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <Label htmlFor="member-role">Role</Label>
              <select
                id="member-role"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as TeamMember["role"] })}
                className={inputClass}
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r === "qa" ? "QA" : r[0].toUpperCase() + r.slice(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <Label htmlFor="member-skills">Skills</Label>
            <TagInput
              id="member-skills"
              value={form.skills}
              onChange={(skills) => setForm({ ...form, skills })}
              placeholder="Type a skill and press Enter (e.g. React, Python, SQL)"
            />
          </div>
          <ErrorBanner message={formError} />
          <div className="flex gap-3">
            <button type="submit" disabled={saving} className={primaryButton}>
              {saving ? "Saving..." : editingId === null ? "Add member" : "Save changes"}
            </button>
            {editingId !== null && (
              <button type="button" onClick={resetForm} className={secondaryButton}>
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className={`mt-8 overflow-x-auto ${cardClass}`}>
          <table className={tableClass}>
            <thead className={theadClass}>
              <tr>
                <th className={thClass}>Name</th>
                <th className={thClass}>Email</th>
                <th className={thClass}>Role</th>
                <th className={thClass}>Skills</th>
                <th className={thClass} />
              </tr>
            </thead>
            <tbody className={tbodyClass}>
              {members.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-ink-2">
                    No team members yet.
                  </td>
                </tr>
              )}
              {members.map((m) => (
                <tr key={m.id} className={editingId === m.id ? "bg-stage-tint" : trClass}>
                  <td className={`${tdClass} font-medium`}>{m.name}</td>
                  <td className={`${tdClass} text-ink-2`}>{m.email}</td>
                  <td className={`${tdClass} text-ink-2`}>{m.role === "qa" ? "QA" : m.role}</td>
                  <td className={tdClass}>
                    <div className="flex flex-wrap gap-1">
                      {m.skills.length === 0 && <span className="text-muted">—</span>}
                      {m.skills.map((s) => (
                        <span
                          key={s}
                          className="rounded-sm border border-line bg-subtle px-1.5 py-px text-xs text-ink-2"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className={`${tdClass} text-right whitespace-nowrap`}>
                    <button onClick={() => startEdit(m)} className="text-xs font-medium text-stage hover:underline">
                      Edit
                    </button>
                    <button
                      onClick={() => handleDelete(m)}
                      className="ml-3 text-xs font-medium text-danger hover:underline"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

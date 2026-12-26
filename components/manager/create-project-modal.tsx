"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Input, Modal, Textarea } from "@/components/ui";

export interface CreateProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (projectId: string) => void;
}

export function CreateProjectModal({
  open,
  onClose,
  onCreated,
}: CreateProjectModalProps) {
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [code, setCode] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [nameError, setNameError] = React.useState<string | null>(null);

  const reset = () => {
    setName("");
    setCode("");
    setDescription("");
    setError(null);
    setNameError(null);
  };

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setNameError(null);

    if (name.trim().length < 2) {
      setNameError("Project name must be at least 2 characters.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          code: code.trim() || null,
          description: description.trim() || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setError(json?.message ?? "Could not create project. Please try again.");
        return;
      }

      const newId: string | undefined = json.data?.id;
      reset();
      onClose();
      if (newId && onCreated) {
        onCreated(newId);
      } else if (newId) {
        router.push(`/manager/projects/${newId}`);
        router.refresh();
      } else {
        router.refresh();
      }
    } catch {
      setError("Network error while creating project. Please retry.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (loading) return;
        reset();
        onClose();
      }}
      title="Create Project"
      description="You'll be added as Project Manager. Late-fee rules stay off until you turn them on."
      footer={
        <>
          <Button
            variant="secondary"
            disabled={loading}
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" form="create-project-form" loading={loading}>
            Create Project
          </Button>
        </>
      }
    >
      <form id="create-project-form" onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <Input
          label="Project Name"
          required
          value={name}
          error={nameError ?? undefined}
          onChange={(e) => {
            setName(e.target.value);
            if (nameError) setNameError(null);
          }}
          placeholder="e.g. SunGrid Rooftop 250kW"
        />
        <Input
          label="Project Code (Optional)"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="e.g. SG-250"
          telemetry
        />
        <Textarea
          label="Project Description (Optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Short overview of the site work for your team."
        />
      </form>
    </Modal>
  );
}

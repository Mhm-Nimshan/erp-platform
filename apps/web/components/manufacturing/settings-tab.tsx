'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitBranch, Plus, Settings2, Sparkles, Sliders } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDecimal } from '@/lib/utils';

interface MfgStageItem {
  id: string;
  departmentId: string;
  code: string;
  name: string;
  defaultDurationMinutes: number;
  requiresQc: boolean;
  sortOrder: number;
  isActive: boolean;
  version: number;
}

interface MfgDepartmentItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  sortOrder: number;
  dailyCapacitySets: string;
  isActive: boolean;
  version: number;
  stages: MfgStageItem[];
}

interface MfgWorkflowTemplateItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  isActive: boolean;
  version: number;
  stages: Array<{
    id: string;
    stageId: string;
    sequenceOrder: number;
    dependsOnStageIds: string[];
    estimatedMinutes: number;
    stage: { id: string; code: string; name: string; department: { id: string; code: string; name: string } };
  }>;
}

interface MfgStatusConfigItem {
  id: string;
  code: string;
  label: string;
  colorTone: string;
  sortOrder: number;
  allowedNextCodes: string[];
  isTerminal: boolean;
  isActive: boolean;
}

interface MfgCustomFieldItem {
  id: string;
  entityType: string;
  fieldKey: string;
  label: string;
  fieldType: string;
  options: string[];
  isRequired: boolean;
  isActive: boolean;
}

export function MfgSettingsTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canManage = can('manufacturing.settings.manage') || can('settings.manage');

  const [deptOpen, setDeptOpen] = React.useState(false);
  const [stageDept, setStageDept] = React.useState<MfgDepartmentItem | null>(null);
  const [fieldOpen, setFieldOpen] = React.useState(false);

  // Dept form
  const [dCode, setDCode] = React.useState('');
  const [dName, setDName] = React.useState('');
  const [dCap, setDCap] = React.useState('10');
  const [dSort, setDSort] = React.useState('10');
  const [dError, setDError] = React.useState<string | null>(null);

  // Stage form
  const [sCode, setSCode] = React.useState('');
  const [sName, setSName] = React.useState('');
  const [sDur, setSDur] = React.useState('60');
  const [sQc, setSQc] = React.useState(false);
  const [sError, setSError] = React.useState<string | null>(null);

  // Custom field form
  const [fEntity, setFEntity] = React.useState<'work_order' | 'bom' | 'material_group'>('work_order');
  const [fKey, setFKey] = React.useState('');
  const [fLabel, setFLabel] = React.useState('');
  const [fType, setFType] = React.useState<'text' | 'number' | 'decimal' | 'date' | 'select' | 'boolean'>('text');
  const [fOptions, setFOptions] = React.useState('');
  const [fRequired, setFRequired] = React.useState(false);
  const [fError, setFError] = React.useState<string | null>(null);

  const departments = useQuery({
    queryKey: ['manufacturing', 'config', 'departments'],
    queryFn: async () => (await api.get<MfgDepartmentItem[]>('/manufacturing/config/departments', { includeInactive: 'true' })).data,
  });

  const templates = useQuery({
    queryKey: ['manufacturing', 'config', 'workflow-templates'],
    queryFn: async () => (await api.get<MfgWorkflowTemplateItem[]>('/manufacturing/config/workflow-templates', { includeInactive: 'true' })).data,
  });

  const statuses = useQuery({
    queryKey: ['manufacturing', 'config', 'statuses'],
    queryFn: async () => (await api.get<MfgStatusConfigItem[]>('/manufacturing/config/statuses')).data,
  });

  const customFields = useQuery({
    queryKey: ['manufacturing', 'config', 'custom-fields'],
    queryFn: async () => (await api.get<MfgCustomFieldItem[]>('/manufacturing/config/custom-fields')).data,
  });

  const seedDefaultsMut = useMutation({
    mutationFn: () =>
      api.post<{ departmentsCreated: number; stagesCreated: number; templateCreated: boolean; statusesCreated: number }>(
        '/manufacturing/config/seed-defaults',
        {},
      ),
    onSuccess: async (res) => {
      const d = res.data;
      toast.success(
        `Defaults initialized: ${d.departmentsCreated} departments, ${d.stagesCreated} stages, ${d.statusesCreated} statuses`,
      );
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'config'] });
    },
    onError: (e) => toast.error(e),
  });

  const createDeptMut = useMutation({
    mutationFn: () =>
      api.post('/manufacturing/config/departments', {
        code: dCode.trim(),
        name: dName.trim(),
        dailyCapacitySets: dCap.trim() || '0',
        sortOrder: Number(dSort) || 0,
      }),
    onSuccess: async () => {
      toast.success('Production unit created');
      setDeptOpen(false);
      setDCode('');
      setDName('');
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'config', 'departments'] });
    },
    onError: (e) => setDError(errorMessage(e)),
  });

  const toggleDeptMut = useMutation({
    mutationFn: (d: MfgDepartmentItem) =>
      api.patch(`/manufacturing/config/departments/${d.id}`, { isActive: !d.isActive, version: d.version }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'config', 'departments'] });
    },
    onError: (e) => toast.error(e),
  });

  const createStageMut = useMutation({
    mutationFn: () =>
      api.post('/manufacturing/config/stages', {
        departmentId: stageDept!.id,
        code: sCode.trim(),
        name: sName.trim(),
        defaultDurationMinutes: Number(sDur) || 60,
        requiresQc: sQc,
      }),
    onSuccess: async () => {
      toast.success('Production stage added');
      setStageDept(null);
      setSCode('');
      setSName('');
      setSQc(false);
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'config', 'departments'] });
    },
    onError: (e) => setSError(errorMessage(e)),
  });

  const upsertFieldMut = useMutation({
    mutationFn: () =>
      api.put('/manufacturing/config/custom-fields', {
        entityType: fEntity,
        fieldKey: fKey.trim(),
        label: fLabel.trim(),
        fieldType: fType,
        options: fType === 'select' ? fOptions.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
        isRequired: fRequired,
      }),
    onSuccess: async () => {
      toast.success('Custom field saved');
      setFieldOpen(false);
      setFKey('');
      setFLabel('');
      setFOptions('');
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'config', 'custom-fields'] });
    },
    onError: (e) => setFError(errorMessage(e)),
  });

  const deptList = React.useMemo(() => departments.data ?? [], [departments.data]);
  const stageNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const d of deptList) {
      for (const s of d.stages) map.set(s.id, s.name);
    }
    return map;
  }, [deptList]);

  return (
    <div className="space-y-6">
      {/* Configuration Center Header */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-primary" aria-hidden="true" />
              Manufacturing Configuration Center
            </CardTitle>
            <CardDescription>
              Configure production units, production stages, parallel/sequential workflow templates, statuses, and custom fields without code changes.
            </CardDescription>
          </div>
          {canManage ? (
            <Button size="sm" variant="secondary" loading={seedDefaultsMut.isPending} onClick={() => seedDefaultsMut.mutate()}>
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Initialize Furniture Defaults
            </Button>
          ) : null}
        </CardHeader>
      </Card>

      {/* Departments & Production Stages */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Production Units &amp; Stages</CardTitle>
            <CardDescription>Create, reorder, activate, or deactivate production units (departments) and their stages. Each unit can have its own item BOMs.</CardDescription>
          </div>
          {canManage ? (
            <Button size="sm" onClick={() => { setDError(null); setDeptOpen(true); }}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Production Unit
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {deptList.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No production units configured yet. Click &ldquo;Initialize Furniture Defaults&rdquo; above to seed Timber &amp; Frame, Foam, Fabric Cutting, Sewing, Upholstery, Finishing, QC, and Packing.
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {deptList.map((d) => (
                <div key={d.id} className="rounded-md border border-border p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{d.name}</span>
                        <span className="font-mono text-xs text-muted-foreground">{d.code}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Daily capacity: {formatDecimal(d.dailyCapacitySets)} sets · Order #{d.sortOrder}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={d.isActive ? 'active' : 'inactive'} />
                      {canManage ? (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => toggleDeptMut.mutate(d)}>
                            {d.isActive ? 'Disable' : 'Enable'}
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => { setSError(null); setStageDept(d); }}>
                            <Plus className="h-3 w-3" aria-hidden="true" /> Stage
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {d.stages.length > 0 ? (
                    <div className="space-y-1 border-t border-border pt-2">
                      {d.stages.map((s) => (
                        <div key={s.id} className="flex items-center justify-between text-xs">
                          <span>
                            <span className="font-medium">{s.name}</span>{' '}
                            <span className="font-mono text-muted-foreground">({s.code})</span>
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-muted-foreground">{s.defaultDurationMinutes}m</span>
                            {s.requiresQc ? <Badge tone="warning">QC Gate</Badge> : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Workflow Templates */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <GitBranch className="h-4 w-4 text-primary" aria-hidden="true" />
            Product Workflow Templates (Parallel &amp; Sequential Stages)
          </CardTitle>
          <CardDescription>Define stage dependencies per product type so independent stages (e.g. Timber, Foam, Cutting) run in parallel.</CardDescription>
        </CardHeader>
        <CardContent>
          {(templates.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No workflow templates configured yet.</p>
          ) : (
            <div className="space-y-3">
              {(templates.data ?? []).map((t) => (
                <div key={t.id} className="rounded-md border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-sm">{t.name}</span>{' '}
                      <span className="font-mono text-xs text-muted-foreground">({t.code})</span>
                    </div>
                    {t.isDefault ? <Badge tone="info">Default</Badge> : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {t.stages.map((st) => (
                      <div key={st.id} className="rounded border border-border bg-muted/30 px-2.5 py-1.5 text-xs">
                        <p className="font-medium">{st.stage.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {st.stage.department.name} · {st.estimatedMinutes}m
                          {st.dependsOnStageIds.length === 0
                            ? ' · Parallel start'
                            : ` · After: ${st.dependsOnStageIds.map((id) => stageNameById.get(id) ?? id.slice(0, 6)).join(', ')}`}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Status Workflow & Custom Fields */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Configurable Order Statuses</CardTitle>
            <CardDescription>End-to-end manufacturing order statuses and allowed transitions.</CardDescription>
          </CardHeader>
          <CardContent>
            {(statuses.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No custom status workflow seeded yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {(statuses.data ?? []).map((s) => (
                  <Badge key={s.id} tone={(s.colorTone as 'neutral' | 'info' | 'success' | 'warning' | 'danger') || 'neutral'}>
                    {s.label}
                  </Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sliders className="h-4 w-4 text-primary" aria-hidden="true" />
                Custom Fields
              </CardTitle>
              <CardDescription>Add business-specific fields to Work Orders, BOMs, or Material Groups.</CardDescription>
            </div>
            {canManage ? (
              <Button size="sm" variant="secondary" onClick={() => { setFError(null); setFieldOpen(true); }}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Field
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {(customFields.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No custom fields configured yet.</p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border text-xs">
                {(customFields.data ?? []).map((f) => (
                  <div key={f.id} className="flex items-center justify-between p-2">
                    <div>
                      <span className="font-medium">{f.label}</span>{' '}
                      <span className="font-mono text-muted-foreground">({f.entityType}.{f.fieldKey})</span>
                    </div>
                    <Badge tone="neutral">{f.fieldType}{f.isRequired ? ' *' : ''}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Add Department Dialog */}
      <Dialog open={deptOpen} onOpenChange={setDeptOpen}>
        <DialogContent title="New Production Unit">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createDeptMut.mutate(); }}>
            <FormError message={dError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Code" htmlFor="md-code" required>
                <Input id="md-code" required placeholder="e.g. UPHOLSTERY" value={dCode} onChange={(e) => setDCode(e.target.value)} />
              </Field>
              <Field label="Name" htmlFor="md-name" required>
                <Input id="md-name" required placeholder="e.g. Upholstery" value={dName} onChange={(e) => setDName(e.target.value)} />
              </Field>
              <Field label="Daily Capacity (Sets)" htmlFor="md-cap">
                <Input id="md-cap" className="font-mono" value={dCap} onChange={(e) => setDCap(e.target.value)} />
              </Field>
              <Field label="Sort Order" htmlFor="md-sort">
                <Input id="md-sort" type="number" min={0} value={dSort} onChange={(e) => setDSort(e.target.value)} />
              </Field>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setDeptOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createDeptMut.isPending}>Create Production Unit</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Stage Dialog */}
      <Dialog open={Boolean(stageDept)} onOpenChange={(o) => !o && setStageDept(null)}>
        <DialogContent title={stageDept ? `Add Production Stage — ${stageDept.name}` : 'Add Stage'}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createStageMut.mutate(); }}>
            <FormError message={sError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Stage Code" htmlFor="ms-code" required>
                <Input id="ms-code" required placeholder="e.g. STG_UPHOLSTERY" value={sCode} onChange={(e) => setSCode(e.target.value)} />
              </Field>
              <Field label="Stage Name" htmlFor="ms-name" required>
                <Input id="ms-name" required placeholder="e.g. Upholstery Assembly" value={sName} onChange={(e) => setSName(e.target.value)} />
              </Field>
              <Field label="Default Duration (min)" htmlFor="ms-dur">
                <Input id="ms-dur" type="number" min={1} value={sDur} onChange={(e) => setSDur(e.target.value)} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={sQc} onChange={(e) => setSQc(e.target.checked)} />
              Requires Quality Control Gate
            </label>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setStageDept(null)}>Cancel</Button>
              <Button type="submit" loading={createStageMut.isPending}>Add Stage</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Custom Field Dialog */}
      <Dialog open={fieldOpen} onOpenChange={setFieldOpen}>
        <DialogContent title="Add Manufacturing Custom Field">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); upsertFieldMut.mutate(); }}>
            <FormError message={fError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Entity" htmlFor="cf-ent">
                <Select id="cf-ent" value={fEntity} onChange={(e) => setFEntity(e.target.value as 'work_order' | 'bom' | 'material_group')}>
                  <option value="work_order">Work Order</option>
                  <option value="bom">Bill of Materials</option>
                  <option value="material_group">Material Group</option>
                </Select>
              </Field>
              <Field label="Field Type" htmlFor="cf-type">
                <Select id="cf-type" value={fType} onChange={(e) => setFType(e.target.value as 'text' | 'number' | 'decimal' | 'date' | 'select' | 'boolean')}>
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="decimal">Decimal</option>
                  <option value="date">Date</option>
                  <option value="select">Select Dropdown</option>
                  <option value="boolean">Yes / No</option>
                </Select>
              </Field>
              <Field label="Field Key" htmlFor="cf-key" required>
                <Input id="cf-key" required placeholder="e.g. fabric_shade" value={fKey} onChange={(e) => setFKey(e.target.value)} />
              </Field>
              <Field label="Display Label" htmlFor="cf-lbl" required>
                <Input id="cf-lbl" required placeholder="e.g. Fabric Shade" value={fLabel} onChange={(e) => setFLabel(e.target.value)} />
              </Field>
            </div>
            {fType === 'select' ? (
              <Field label="Options (comma-separated)" htmlFor="cf-opt">
                <Input id="cf-opt" placeholder="Beige, Charcoal, Navy" value={fOptions} onChange={(e) => setFOptions(e.target.value)} />
              </Field>
            ) : null}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={fRequired} onChange={(e) => setFRequired(e.target.checked)} />
              Required field
            </label>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setFieldOpen(false)}>Cancel</Button>
              <Button type="submit" loading={upsertFieldMut.isPending}>Save Custom Field</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

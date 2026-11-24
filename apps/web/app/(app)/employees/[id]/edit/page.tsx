'use client';

import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { EmployeeForm } from '@/components/employees/employee-form';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Card, CardContent } from '@/components/ui/card';
import { ErrorState, PageSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { EmployeeDetail } from '@/lib/types';

export default function EditEmployeePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const q = useQuery({ queryKey: ['employee', id], queryFn: async () => (await api.get<EmployeeDetail>(`/employees/${id}`)).data });
  return (
    <RequirePermission anyOf={['employees.update']}>
      <PageHeader title={q.data ? `Edit ${q.data.fullName}` : 'Edit employee'} description="Changes to department, designation, branch or manager are recorded in the history. Saving is refused if someone else changed the record meanwhile." />
      {q.isPending ? <PageSkeleton /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : (
        <Card>
          <CardContent>
            <EmployeeForm
              key={q.data.version}
              employee={q.data}
              onSaved={() => {
                toast.success('Employee updated');
                router.push(`/employees/${id}`);
              }}
            />
          </CardContent>
        </Card>
      )}
    </RequirePermission>
  );
}

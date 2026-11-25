'use client';

import { useRouter } from 'next/navigation';
import { EmployeeForm } from '@/components/employees/employee-form';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';

export default function NewEmployeePage() {
  const router = useRouter();
  const toast = useToast();
  return (
    <RequirePermission anyOf={['employees.create']}>
      <PageHeader title="New employee" description="The employee number is assigned automatically. Leave entitlements are granted after creation." />
      <Card>
        <CardContent>
          <EmployeeForm
            onSaved={(id) => {
              toast.success('Employee created');
              router.push(`/employees/${id}`);
            }}
          />
        </CardContent>
      </Card>
    </RequirePermission>
  );
}

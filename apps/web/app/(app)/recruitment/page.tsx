'use client';

import * as React from 'react';
import { Suspense } from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { ApplicationsTab } from '@/components/recruitment/applications-tab';
import { CandidatesTab } from '@/components/recruitment/candidates-tab';
import { InterviewsOffersTab } from '@/components/recruitment/interviews-offers-tab';
import { VacanciesTab } from '@/components/recruitment/vacancies-tab';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';
import { useSession } from '@/lib/session';

function RecruitmentWorkspace() {
  const { can } = useSession();
  const canView = can('recruitment.view');

  const tabs = React.useMemo<TabDef[]>(() => {
    const list: TabDef[] = [];
    if (canView) {
      list.push({ id: 'vacancies', label: 'Vacancies & Funnel' });
      list.push({ id: 'candidates', label: 'Candidates' });
      list.push({ id: 'applications', label: 'Applications & Pipeline' });
    }
    list.push({ id: 'interviews-offers', label: 'Interviews & Offers' });
    return list;
  }, [canView]);

  const [activeTab, setActiveTab] = React.useState<string>(() => tabs[0]?.id ?? 'interviews-offers');
  const currentTab = tabs.some((t) => t.id === activeTab) ? activeTab : (tabs[0]?.id ?? 'interviews-offers');

  return (
    <>
      <PageHeader
        title="Recruitment"
        description="Hiring funnel analytics, job requisitions, candidate pool, pipeline stages, interviews, and job offers."
      />
      <Tabs tabs={tabs} value={currentTab} onChange={setActiveTab} label="Recruitment sections" />
      <div {...panelProps(currentTab)}>
        {currentTab === 'vacancies' ? <VacanciesTab /> : null}
        {currentTab === 'candidates' ? <CandidatesTab /> : null}
        {currentTab === 'applications' ? <ApplicationsTab /> : null}
        {currentTab === 'interviews-offers' ? <InterviewsOffersTab /> : null}
      </div>
    </>
  );
}

export default function RecruitmentPage() {
  return (
    <RequirePermission anyOf={['recruitment.view', 'recruitment.manage', 'recruitment.interview']}>
      <Suspense>
        <RecruitmentWorkspace />
      </Suspense>
    </RequirePermission>
  );
}

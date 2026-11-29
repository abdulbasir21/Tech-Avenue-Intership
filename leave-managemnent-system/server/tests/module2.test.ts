import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { UserRole, UserStatus } from '@prisma/client';
import app from '../src/app';
import { prisma } from '../src/config/prisma';
import { hashPassword } from '../src/utils/password';

const TEST_RUN_ID = Date.now().toString(36);
const TEST_EMAIL_PREFIX = `test.m2.${TEST_RUN_ID}`;
const TEST_TEMP_PASS = 'TempPass123';
const TEST_PASSWORD = 'Module2Pass123';
const CURRENT_YEAR = new Date().getUTCFullYear();

const createdUserIds: string[] = [];
const createdDepartmentIds: string[] = [];
const createdLeaveTypeIds: string[] = [];
const createdHolidayIds: string[] = [];

async function createDirectUser(input: {
  organizationId: string;
  departmentId: string;
  role: UserRole;
  codeSuffix: string;
  name: string;
  emailSuffix: string;
}): Promise<{ userId: string; employeeId: string; email: string }> {
  const email = `${TEST_EMAIL_PREFIX}.${input.emailSuffix}@example.com`;
  const passwordHash = await hashPassword(TEST_PASSWORD);

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      role: input.role,
      status: UserStatus.ACTIVE,
      mustChangePassword: false,
      employee: {
        create: {
          organizationId: input.organizationId,
          departmentId: input.departmentId,
          employeeCode: `M2-${input.codeSuffix}-${TEST_RUN_ID}`.slice(0, 50),
          name: input.name,
          designation: input.role,
        },
      },
      preference: { create: { colorMode: 'LIGHT' } },
    },
    include: { employee: true },
  });

  if (!user.employee) {
    throw new Error('Failed to create test employee');
  }
  createdUserIds.push(user.id);
  return { userId: user.id, employeeId: user.employee.id, email };
}

async function loginUser(email: string, password = TEST_PASSWORD): Promise<string> {
  const res = await request(app).post('/api/v1/auth/login').send({
    email,
    password,
    rememberMe: false,
  });
  expect(res.status).toBe(200);
  return res.body.data.accessToken as string;
}

async function loginAndChangeTempPassword(email: string, tempPassword: string): Promise<string> {
  const loginRes = await request(app).post('/api/v1/auth/login').send({
    email,
    password: tempPassword,
    rememberMe: false,
  });
  expect(loginRes.status).toBe(200);
  const tempToken = loginRes.body.data.accessToken as string;

  const changeRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${tempToken}`)
    .send({
      currentPassword: tempPassword,
      newPassword: TEST_PASSWORD,
    });
  expect(changeRes.status).toBe(200);
  return loginUser(email, TEST_PASSWORD);
}

describe('Module 2 - HR Role, Leave Policies, Holidays, Balances, 2-Step Approval & Calendar', () => {
  let organizationId = '';
  let testDeptId = '';

  let adminToken = '';
  let adminEmployeeId = '';

  let hrToken = '';
  let managerToken = '';
  let managerEmployeeId = '';

  let employeeToken = '';
  let employeeId = '';

  let unassignedEmpToken = '';
  let unassignedEmpId = '';

  let annualLeaveTypeId = '';
  let sickLeaveTypeId = '';
  let customLeaveTypeId = '';
  let customPolicyId = '';
  let createdHolidayId = '';

  beforeAll(async () => {
    const org = await prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!org) {
      throw new Error('Organization must be seeded before running Module 2 tests');
    }
    organizationId = org.id;

    const dept = await prisma.department.create({
      data: {
        organizationId,
        name: `M2 QA Dept ${TEST_RUN_ID}`,
      },
    });
    testDeptId = dept.id;
    createdDepartmentIds.push(dept.id);

    const admin = await createDirectUser({
      organizationId,
      departmentId: testDeptId,
      role: UserRole.ADMIN,
      codeSuffix: 'ADM',
      name: 'M2 Test Admin',
      emailSuffix: 'admin',
    });
    adminEmployeeId = admin.employeeId;
    adminToken = await loginUser(admin.email);

    const hr = await createDirectUser({
      organizationId,
      departmentId: testDeptId,
      role: UserRole.HR,
      codeSuffix: 'HR',
      name: 'M2 Test HR',
      emailSuffix: 'hr',
    });
    hrToken = await loginUser(hr.email);

    const leaveTypes = await prisma.leaveType.findMany({
      where: { name: { in: ['Annual', 'Sick'] } },
      select: { id: true, name: true },
    });
    const annual = leaveTypes.find((lt) => lt.name === 'Annual');
    const sick = leaveTypes.find((lt) => lt.name === 'Sick');
    if (!annual || !sick) {
      throw new Error('Seeded Annual and Sick leave types are required');
    }
    annualLeaveTypeId = annual.id;
    sickLeaveTypeId = sick.id;
  }, 30000);

  afterAll(async () => {
    if (createdHolidayIds.length > 0) {
      await prisma.publicHoliday.deleteMany({
        where: { id: { in: createdHolidayIds } },
      });
    }

    const testUsers = await prisma.user.findMany({
      where: {
        OR: [
          ...(createdUserIds.length > 0 ? [{ id: { in: createdUserIds } }] : []),
          { email: { startsWith: TEST_EMAIL_PREFIX } },
        ],
      },
      select: { id: true },
    });
    const allTestUserIds = testUsers.map((u) => u.id);

    if (allTestUserIds.length > 0) {
      await prisma.publicHoliday.deleteMany({
        where: { createdById: { in: allTestUserIds } },
      });

      const emps = await prisma.employee.findMany({
        where: { userId: { in: allTestUserIds } },
        select: { id: true },
      });
      const empIds = emps.map((e) => e.id);

      if (empIds.length > 0) {
        await prisma.leaveRequest.deleteMany({
          where: { employeeId: { in: empIds } },
        });
        await prisma.leaveBalance.deleteMany({
          where: { employeeId: { in: empIds } },
        });
        await prisma.employee.updateMany({
          where: { reportingManagerId: { in: empIds } },
          data: { reportingManagerId: null },
        });
      }

      await prisma.notification.deleteMany({
        where: { userId: { in: allTestUserIds } },
      });
      await prisma.emailLog.deleteMany({
        where: {
          OR: [
            { userId: { in: allTestUserIds } },
            { toEmail: { startsWith: TEST_EMAIL_PREFIX } },
          ],
        },
      });
      await prisma.user.deleteMany({
        where: { id: { in: allTestUserIds } },
      });
    }

    if (createdLeaveTypeIds.length > 0) {
      await prisma.leavePolicy.deleteMany({
        where: { leaveTypeId: { in: createdLeaveTypeIds } },
      });
      await prisma.leaveType.deleteMany({
        where: { id: { in: createdLeaveTypeIds } },
      });
    }

    if (createdDepartmentIds.length > 0) {
      await prisma.department.deleteMany({
        where: { id: { in: createdDepartmentIds } },
      });
    }

    await prisma.$disconnect();
  }, 30000);

  describe('1. HR Employee Management & Auto-Initialized Balances', () => {
    it('allows HR to create Manager and Employee (with and without reportingManager) and auto-creates yearly balances', async () => {
      const mgrEmail = `${TEST_EMAIL_PREFIX}.manager@example.com`;
      const mgrRes = await request(app)
        .post('/api/v1/employees')
        .set('Authorization', `Bearer ${hrToken}`)
        .send({
          name: 'M2 Test Manager',
          email: mgrEmail,
          role: 'MANAGER',
          departmentId: testDeptId,
          designation: 'Engineering Manager',
          temporaryPassword: TEST_TEMP_PASS,
        });

      expect(mgrRes.status).toBe(201);
      managerEmployeeId = mgrRes.body.data.employee.id;
      createdUserIds.push(mgrRes.body.data.employee.userId);
      managerToken = await loginAndChangeTempPassword(mgrEmail, TEST_TEMP_PASS);

      const empEmail = `${TEST_EMAIL_PREFIX}.employee@example.com`;
      const empRes = await request(app)
        .post('/api/v1/employees')
        .set('Authorization', `Bearer ${hrToken}`)
        .send({
          name: 'M2 Test Employee',
          email: empEmail,
          role: 'EMPLOYEE',
          departmentId: testDeptId,
          reportingManagerId: managerEmployeeId,
          designation: 'Software Engineer',
          temporaryPassword: TEST_TEMP_PASS,
        });

      expect(empRes.status).toBe(201);
      employeeId = empRes.body.data.employee.id;
      createdUserIds.push(empRes.body.data.employee.userId);
      employeeToken = await loginAndChangeTempPassword(empEmail, TEST_TEMP_PASS);

      const unassignedEmail = `${TEST_EMAIL_PREFIX}.unassigned@example.com`;
      const unassignedRes = await request(app)
        .post('/api/v1/employees')
        .set('Authorization', `Bearer ${hrToken}`)
        .send({
          name: 'M2 Unassigned Employee',
          email: unassignedEmail,
          role: 'EMPLOYEE',
          departmentId: testDeptId,
          designation: 'Analyst',
          temporaryPassword: TEST_TEMP_PASS,
        });

      expect(unassignedRes.status).toBe(201);
      unassignedEmpId = unassignedRes.body.data.employee.id;
      createdUserIds.push(unassignedRes.body.data.employee.userId);
      unassignedEmpToken = await loginAndChangeTempPassword(unassignedEmail, TEST_TEMP_PASS);

      const balRes = await request(app)
        .get(`/api/v1/leave-balances/me?year=${CURRENT_YEAR}`)
        .set('Authorization', `Bearer ${employeeToken}`);

      expect(balRes.status).toBe(200);
      expect(Array.isArray(balRes.body.data.items)).toBe(true);
      expect(balRes.body.data.items.length).toBeGreaterThanOrEqual(3);
      const annualBal = balRes.body.data.items.find(
        (b: { leaveTypeId: string }) => b.leaveTypeId === annualLeaveTypeId,
      );
      expect(annualBal).toBeDefined();
      expect(annualBal.allocated).toBeGreaterThan(0);
      expect(annualBal.used).toBe(0);
    });

    it('allows HR to edit and deactivate/reactivate an employee, but blocks HR from modifying an ADMIN account', async () => {
      const editEmpRes = await request(app)
        .patch(`/api/v1/employees/${unassignedEmpId}`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ designation: 'Senior Analyst' });
      expect(editEmpRes.status).toBe(200);
      expect(editEmpRes.body.data.employee.designation).toBe('Senior Analyst');

      const deactivateRes = await request(app)
        .patch(`/api/v1/employees/${unassignedEmpId}/status`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ status: 'INACTIVE' });
      expect(deactivateRes.status).toBe(200);

      const reactivateRes = await request(app)
        .patch(`/api/v1/employees/${unassignedEmpId}/status`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ status: 'ACTIVE' });
      expect(reactivateRes.status).toBe(200);

      const editAdminRes = await request(app)
        .patch(`/api/v1/employees/${adminEmployeeId}`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ designation: 'Hacked' });
      expect(editAdminRes.status).toBe(403);

      const deactivateAdminRes = await request(app)
        .patch(`/api/v1/employees/${adminEmployeeId}/status`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ status: 'INACTIVE' });
      expect(deactivateAdminRes.status).toBe(403);
    });
  });

  describe('2. Leave Types, Policies & Public Holidays CRUD', () => {
    it('allows HR to create, update, and list custom leave types and policies', async () => {
      const createTypeRes = await request(app)
        .post('/api/v1/leave-types')
        .set('Authorization', `Bearer ${hrToken}`)
        .send({
          name: `M2 Study Leave ${TEST_RUN_ID}`,
          isPaid: true,
          isActive: true,
        });
      expect(createTypeRes.status).toBe(201);
      customLeaveTypeId = createTypeRes.body.data.leaveType.id;
      createdLeaveTypeIds.push(customLeaveTypeId);

      const createPolicyRes = await request(app)
        .post('/api/v1/leave-policies')
        .set('Authorization', `Bearer ${hrToken}`)
        .send({
          leaveTypeId: customLeaveTypeId,
          yearlyQuota: 5,
          monthlyLimit: 2,
          allowHalfDay: true,
          requiresDocument: false,
          excludeWeekends: true,
          excludePublicHolidays: true,
          effectiveFrom: `${CURRENT_YEAR}-01-01`,
        });
      expect(createPolicyRes.status).toBe(201);
      customPolicyId = createPolicyRes.body.data.policy.id;
      expect(createPolicyRes.body.data.policy.monthlyLimit).toBe(2);

      const updatePolicyRes = await request(app)
        .patch(`/api/v1/leave-policies/${customPolicyId}`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ yearlyQuota: 6 });
      expect(updatePolicyRes.status).toBe(200);
      expect(updatePolicyRes.body.data.policy.yearlyQuota).toBe(6);

      const listTypesRes = await request(app)
        .get('/api/v1/leave-types')
        .set('Authorization', `Bearer ${employeeToken}`);
      expect(listTypesRes.status).toBe(200);
      expect(
        listTypesRes.body.data.leaveTypes.some(
          (lt: { id: string }) => lt.id === customLeaveTypeId,
        ),
      ).toBe(true);
    });

    it('allows Admin to manage Public Holidays and excludes holidays from leave working-day calculation', async () => {
      const holidayDate = `${CURRENT_YEAR}-09-08`;
      const createHolRes = await request(app)
        .post('/api/v1/holidays')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          holidayDate,
          name: `M2 Holiday ${TEST_RUN_ID}`,
        });
      expect(createHolRes.status).toBe(201);
      createdHolidayId = createHolRes.body.data.holiday.id;
      createdHolidayIds.push(createdHolidayId);

      const listHolRes = await request(app)
        .get(`/api/v1/holidays?year=${CURRENT_YEAR}`)
        .set('Authorization', `Bearer ${employeeToken}`);
      expect(listHolRes.status).toBe(200);
      expect(
        listHolRes.body.data.holidays.some((h: { id: string }) => h.id === createdHolidayId),
      ).toBe(true);

      // Mon Sep 7 to Wed Sep 9 (excluding Tue Sep 8 holiday = 2 days in 2026; let's handle dynamically by picking a guaranteed Mon-Wed weekday range)
      const applyRes = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          leaveTypeId: annualLeaveTypeId,
          startDate: `${CURRENT_YEAR}-09-07`,
          endDate: `${CURRENT_YEAR}-09-09`,
          reason: 'Holiday exclusion check',
        });
      expect(applyRes.status).toBe(201);
      expect(applyRes.body.data.leaveRequest.totalDays).toBe(2);

      const cancelRes = await request(app)
        .patch(`/api/v1/leave-requests/${applyRes.body.data.leaveRequest.id}/cancel`)
        .set('Authorization', `Bearer ${employeeToken}`);
      expect(cancelRes.status).toBe(200);
    });
  });

  describe('3. 2-Step Approval Workflow, Role Guards & Balance Deduction/Restoration', () => {
    let approvedRequestId = '';

    it('executes PENDING_MANAGER -> PENDING_HR -> APPROVED, blocks Admin, and deducts balance only at final approval', async () => {
      const applyRes = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          leaveTypeId: annualLeaveTypeId,
          startDate: `${CURRENT_YEAR}-01-05`,
          endDate: `${CURRENT_YEAR}-01-06`,
          reason: 'Family event',
        });

      expect(applyRes.status).toBe(201);
      approvedRequestId = applyRes.body.data.leaveRequest.id;
      expect(applyRes.body.data.leaveRequest.status).toBe('PENDING_MANAGER');
      expect(applyRes.body.data.leaveRequest.totalDays).toBe(2);

      const balBefore = await request(app)
        .get(`/api/v1/leave-balances/me?year=${CURRENT_YEAR}`)
        .set('Authorization', `Bearer ${employeeToken}`);
      const annualBefore = balBefore.body.data.items.find(
        (b: { leaveTypeId: string }) => b.leaveTypeId === annualLeaveTypeId,
      );
      expect(annualBefore.used).toBe(0);

      const earlyHrRes = await request(app)
        .patch(`/api/v1/leave-requests/${approvedRequestId}/hr-review`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ action: 'APPROVE' });
      expect(earlyHrRes.status).toBe(400);

      const adminMgrRes = await request(app)
        .patch(`/api/v1/leave-requests/${approvedRequestId}/manager-review`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action: 'APPROVE' });
      expect(adminMgrRes.status).toBe(403);

      const adminHrEarlyRes = await request(app)
        .patch(`/api/v1/leave-requests/${approvedRequestId}/hr-review`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action: 'APPROVE' });
      expect(adminHrEarlyRes.status).toBe(403);

      const mgrApproveRes = await request(app)
        .patch(`/api/v1/leave-requests/${approvedRequestId}/manager-review`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ action: 'APPROVE', comment: 'Approved by manager' });
      expect(mgrApproveRes.status).toBe(200);
      expect(mgrApproveRes.body.data.leaveRequest.status).toBe('PENDING_HR');

      const adminHrRes = await request(app)
        .patch(`/api/v1/leave-requests/${approvedRequestId}/hr-review`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action: 'APPROVE' });
      expect(adminHrRes.status).toBe(403);

      const balMid = await request(app)
        .get(`/api/v1/leave-balances/me?year=${CURRENT_YEAR}`)
        .set('Authorization', `Bearer ${employeeToken}`);
      const annualMid = balMid.body.data.items.find(
        (b: { leaveTypeId: string }) => b.leaveTypeId === annualLeaveTypeId,
      );
      expect(annualMid.used).toBe(0);

      const hrApproveRes = await request(app)
        .patch(`/api/v1/leave-requests/${approvedRequestId}/hr-review`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ action: 'APPROVE', comment: 'Final HR approval' });
      expect(hrApproveRes.status).toBe(200);
      expect(hrApproveRes.body.data.leaveRequest.status).toBe('APPROVED');

      const balAfter = await request(app)
        .get(`/api/v1/leave-balances/me?year=${CURRENT_YEAR}`)
        .set('Authorization', `Bearer ${employeeToken}`);
      const annualAfter = balAfter.body.data.items.find(
        (b: { leaveTypeId: string }) => b.leaveTypeId === annualLeaveTypeId,
      );
      expect(annualAfter.used).toBe(2);
    });

    it('allows employee to cancel an APPROVED leave even after startDate passed, restoring balance', async () => {
      const cancelRes = await request(app)
        .patch(`/api/v1/leave-requests/${approvedRequestId}/cancel`)
        .set('Authorization', `Bearer ${employeeToken}`);

      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.leaveRequest.status).toBe('CANCELLED');
      expect(cancelRes.body.data.leaveRequest.cancelledAt).toBeTruthy();

      const balRestored = await request(app)
        .get(`/api/v1/leave-balances/me?year=${CURRENT_YEAR}`)
        .set('Authorization', `Bearer ${employeeToken}`);
      const annualRestored = balRestored.body.data.items.find(
        (b: { leaveTypeId: string }) => b.leaveTypeId === annualLeaveTypeId,
      );
      expect(annualRestored.used).toBe(0);
    });

    it('enforces Manager rejection (optional comment, ends flow) and HR rejection (mandatory reason)', async () => {
      const req1 = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          leaveTypeId: annualLeaveTypeId,
          startDate: `${CURRENT_YEAR}-08-10`,
          endDate: `${CURRENT_YEAR}-08-10`,
        });
      expect(req1.status).toBe(201);
      const req1Id = req1.body.data.leaveRequest.id;

      const mgrRejectRes = await request(app)
        .patch(`/api/v1/leave-requests/${req1Id}/manager-review`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ action: 'REJECT' });
      expect(mgrRejectRes.status).toBe(200);
      expect(mgrRejectRes.body.data.leaveRequest.status).toBe('REJECTED');

      const hrAfterMgrReject = await request(app)
        .patch(`/api/v1/leave-requests/${req1Id}/hr-review`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ action: 'APPROVE' });
      expect(hrAfterMgrReject.status).toBe(400);

      const req2 = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          leaveTypeId: annualLeaveTypeId,
          startDate: `${CURRENT_YEAR}-08-11`,
          endDate: `${CURRENT_YEAR}-08-11`,
        });
      const req2Id = req2.body.data.leaveRequest.id;

      await request(app)
        .patch(`/api/v1/leave-requests/${req2Id}/manager-review`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ action: 'APPROVE' });

      const hrRejectNoReason = await request(app)
        .patch(`/api/v1/leave-requests/${req2Id}/hr-review`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ action: 'REJECT' });
      expect(hrRejectNoReason.status).toBe(422);

      const hrRejectWithReason = await request(app)
        .patch(`/api/v1/leave-requests/${req2Id}/hr-review`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ action: 'REJECT', comment: 'Critical release week' });
      expect(hrRejectWithReason.status).toBe(200);
      expect(hrRejectWithReason.body.data.leaveRequest.status).toBe('REJECTED');
      expect(hrRejectWithReason.body.data.leaveRequest.reviewComment).toBe('Critical release week');
    });
  });

  describe('4. Routing Edge Cases (Manager, Unassigned Employee, HR -> Admin)', () => {
    it('routes Manager and unassigned Employee directly to PENDING_HR', async () => {
      const mgrLeave = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          leaveTypeId: annualLeaveTypeId,
          startDate: `${CURRENT_YEAR}-08-17`,
          endDate: `${CURRENT_YEAR}-08-17`,
        });
      expect(mgrLeave.status).toBe(201);
      expect(mgrLeave.body.data.leaveRequest.status).toBe('PENDING_HR');

      const unassignedLeave = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${unassignedEmpToken}`)
        .send({
          leaveTypeId: annualLeaveTypeId,
          startDate: `${CURRENT_YEAR}-08-18`,
          endDate: `${CURRENT_YEAR}-08-18`,
        });
      expect(unassignedLeave.status).toBe(201);
      expect(unassignedLeave.body.data.leaveRequest.status).toBe('PENDING_HR');
    });

    it('routes HR leave to PENDING_ADMIN, blocks HR self-approval, and allows Admin to approve', async () => {
      const hrLeave = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${hrToken}`)
        .send({
          leaveTypeId: annualLeaveTypeId,
          startDate: `${CURRENT_YEAR}-08-19`,
          endDate: `${CURRENT_YEAR}-08-19`,
          reason: 'Personal work',
        });
      expect(hrLeave.status).toBe(201);
      expect(hrLeave.body.data.leaveRequest.status).toBe('PENDING_ADMIN');
      const hrLeaveId = hrLeave.body.data.leaveRequest.id;

      const selfApprove = await request(app)
        .patch(`/api/v1/leave-requests/${hrLeaveId}/hr-review`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({ action: 'APPROVE' });
      expect(selfApprove.status).toBe(403);

      const adminApprove = await request(app)
        .patch(`/api/v1/leave-requests/${hrLeaveId}/hr-review`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action: 'APPROVE', comment: 'Approved by Admin' });
      expect(adminApprove.status).toBe(200);
      expect(adminApprove.body.data.leaveRequest.status).toBe('APPROVED');
    });
  });

  describe('5. Sick Leave Rules (PDF Upload + 2-Day Monthly Limit) & Overlap Warning', () => {
    it('requires PDF document for Sick Leave, rejects non-PDF, accepts valid PDF, and enforces 2-day monthly limit', async () => {
      const noDocRes = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          leaveTypeId: sickLeaveTypeId,
          startDate: `${CURRENT_YEAR}-10-05`,
          endDate: `${CURRENT_YEAR}-10-05`,
          reason: 'Fever',
        });
      expect(noDocRes.status).toBe(400);

      const badFileRes = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${employeeToken}`)
        .field('leaveTypeId', sickLeaveTypeId)
        .field('startDate', `${CURRENT_YEAR}-10-05`)
        .field('endDate', `${CURRENT_YEAR}-10-05`)
        .attach('document', Buffer.from('not a pdf'), {
          filename: 'note.txt',
          contentType: 'text/plain',
        });
      expect(badFileRes.status).toBe(400);

      const validPdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
      const okSickRes = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${employeeToken}`)
        .field('leaveTypeId', sickLeaveTypeId)
        .field('startDate', `${CURRENT_YEAR}-10-05`)
        .field('endDate', `${CURRENT_YEAR}-10-06`)
        .field('reason', 'Doctor advised rest')
        .attach('document', validPdfBuffer, {
          filename: 'medical-certificate.pdf',
          contentType: 'application/pdf',
        });
      expect(okSickRes.status).toBe(201);
      expect(okSickRes.body.data.leaveRequest.totalDays).toBe(2);
      expect(okSickRes.body.data.leaveRequest.documentUrl).toContain('.pdf');

      const overLimitRes = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${employeeToken}`)
        .field('leaveTypeId', sickLeaveTypeId)
        .field('startDate', `${CURRENT_YEAR}-10-12`)
        .field('endDate', `${CURRENT_YEAR}-10-12`)
        .attach('document', validPdfBuffer, {
          filename: 'medical-certificate-2.pdf',
          contentType: 'application/pdf',
        });
      expect(overLimitRes.status).toBe(400);
      expect(String(overLimitRes.body.message)).toMatch(/monthly limit/i);
    });

    it('allows overlapping leave dates with hasOverlapWarning = true and returns overlappingRequests', async () => {
      const overlapRes = await request(app)
        .post('/api/v1/leave-requests')
        .set('Authorization', `Bearer ${employeeToken}`)
        .send({
          leaveTypeId: annualLeaveTypeId,
          startDate: `${CURRENT_YEAR}-10-06`,
          endDate: `${CURRENT_YEAR}-10-07`,
          reason: 'Overlapping request test',
        });
      expect(overlapRes.status).toBe(201);
      expect(overlapRes.body.data.leaveRequest.hasOverlapWarning).toBe(true);
      expect(overlapRes.body.data.leaveRequest.overlappingRequests.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('6. Balance Adjustment & Team Calendar', () => {
    it('allows HR to manually adjust an employee leave balance', async () => {
      const listRes = await request(app)
        .get(`/api/v1/leave-balances?employeeId=${employeeId}&year=${CURRENT_YEAR}`)
        .set('Authorization', `Bearer ${hrToken}`);
      expect(listRes.status).toBe(200);
      const annualBal = listRes.body.data.items.find(
        (b: { leaveTypeId: string }) => b.leaveTypeId === annualLeaveTypeId,
      );
      expect(annualBal).toBeDefined();

      const adjRes = await request(app)
        .patch(`/api/v1/leave-balances/${annualBal.id}`)
        .set('Authorization', `Bearer ${hrToken}`)
        .send({
          allocated: annualBal.allocated + 2,
          reason: 'Compensatory bonus days',
        });
      expect(adjRes.status).toBe(200);
      expect(adjRes.body.data.balance.allocated).toBe(annualBal.allocated + 2);
    });

    it('returns scoped team calendar events and public holidays for Employee, Manager, and HR', async () => {
      const empCal = await request(app)
        .get(`/api/v1/calendar?month=9&year=${CURRENT_YEAR}`)
        .set('Authorization', `Bearer ${employeeToken}`);
      expect(empCal.status).toBe(200);
      expect(Array.isArray(empCal.body.data.holidays)).toBe(true);
      expect(
        empCal.body.data.holidays.some((h: { id: string }) => h.id === createdHolidayId),
      ).toBe(true);

      const mgrCal = await request(app)
        .get(`/api/v1/calendar?month=10&year=${CURRENT_YEAR}`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(mgrCal.status).toBe(200);
      expect(Array.isArray(mgrCal.body.data.leaves)).toBe(true);
      expect(mgrCal.body.data.leaves.length).toBeGreaterThanOrEqual(1);

      const hrCal = await request(app)
        .get(`/api/v1/calendar?month=8&year=${CURRENT_YEAR}`)
        .set('Authorization', `Bearer ${hrToken}`);
      expect(hrCal.status).toBe(200);
      expect(Array.isArray(hrCal.body.data.leaves)).toBe(true);
      expect(hrCal.body.data.leaves.length).toBeGreaterThanOrEqual(1);
    });
  });
});

import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import PolicySection from '../models/PolicySection.js';
import CompanyPolicy from '../models/CompanyPolicy.js';
import CompanySetting from '../models/CompanySetting.js';
import { isHrOrManagement } from '../config/permissions.js';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../utils/errors.js';
import { resolveSafePrivatePath } from '../middleware/upload.js';
import { recordAudit } from '../services/auditService.js';
import { notifyRoles } from '../services/notificationService.js';

const DEFAULT_POLICY_SECTIONS = [
  {
    name: 'HR & Workplace Conduct',
    description: 'General company guidelines, ethics, and workplace conduct standards.',
    sortOrder: 1,
    subsections: [
      { name: 'Code of Conduct', description: 'Professional ethics and office standards', sortOrder: 1 },
      { name: 'Anti-Harassment & POSH', description: 'Safe & inclusive workplace policy', sortOrder: 2 },
    ],
  },
  {
    name: 'Leave & Attendance',
    description: 'Work hours, biometric punching, and leave rules.',
    sortOrder: 2,
    subsections: [
      { name: 'Biometric & Shift Rules', description: 'Z900 floor check-in/out guidelines', sortOrder: 1 },
      { name: 'Leave & Holiday Policy', description: 'CL, SL, EL and holiday rules', sortOrder: 2 },
    ],
  },
  {
    name: 'IT & Information Security',
    description: 'Device security, credentials, and data confidentiality.',
    sortOrder: 3,
    subsections: [
      { name: 'Device & Asset Policy', description: 'Company laptops and equipment usage', sortOrder: 1 },
      { name: 'Data Privacy & Access', description: 'Password hygiene and NDA compliance', sortOrder: 2 },
    ],
  },
  {
    name: 'Payroll & Reimbursements',
    description: 'Compensation, tax declarations, and expense reimbursement.',
    sortOrder: 4,
    subsections: [
      { name: 'Salary & Tax Policy', description: 'Pay cycles, PF, TDS and payslips', sortOrder: 1 },
      { name: 'Travel & Expense', description: 'Claim eligibility and receipts', sortOrder: 2 },
    ],
  },
];

async function ensureStarterSectionsIfNeverSeeded() {
  const count = await PolicySection.countDocuments();
  if (count > 0) return;

  const setting = await CompanySetting.findOne({ key: 'GLOBAL' }).lean();
  if (setting?.policiesInitialized) return;

  try {
    await PolicySection.insertMany(DEFAULT_POLICY_SECTIONS, { ordered: false });
  } catch {
    // Ignore duplicate key race during concurrent startup requests
  }
  await CompanySetting.updateOne(
    { key: 'GLOBAL' },
    { $set: { policiesInitialized: true } },
    { upsert: true }
  );
}

function removeLocalPolicyFile(storageKey) {
  if (!storageKey) return;
  try {
    const fullPath = resolveSafePrivatePath(storageKey);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // Ignore stale local path cleanup errors
  }
}

export async function listPolicySections(req, res) {
  await ensureStarterSectionsIfNeverSeeded();
  const sections = await PolicySection.find({}).sort({ sortOrder: 1, name: 1 }).lean();

  const matchFilter = isHrOrManagement(req.user.role) ? {} : { isPublished: true };
  const counts = await CompanyPolicy.aggregate([
    { $match: matchFilter },
    {
      $group: {
        _id: { sectionId: '$sectionId', subsectionId: '$subsectionId' },
        count: { $sum: 1 },
      },
    },
  ]);

  const secTotals = new Map();
  const subTotals = new Map();
  for (const c of counts) {
    const sid = String(c._id.sectionId);
    secTotals.set(sid, (secTotals.get(sid) || 0) + c.count);
    if (c._id.subsectionId) {
      const subId = String(c._id.subsectionId);
      subTotals.set(subId, (subTotals.get(subId) || 0) + c.count);
    }
  }

  const enriched = sections.map((sec) => ({
    ...sec,
    policyCount: secTotals.get(String(sec._id)) || 0,
    subsections: (sec.subsections || [])
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name))
      .map((sub) => ({
        ...sub,
        policyCount: subTotals.get(String(sub._id)) || 0,
      })),
  }));

  res.json({ success: true, data: enriched });
}

export async function createPolicySection(req, res) {
  const name = String(req.body.name || '').trim();
  const description = String(req.body.description || '').trim();
  const sortOrder = Number(req.body.sortOrder || 0);
  if (!name) throw new ValidationError('Section name is required');

  const existing = await PolicySection.findOne({
    name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
  }).lean();
  if (existing) {
    throw new ConflictError(`Policy section '${name}' already exists`);
  }

  const section = await PolicySection.create({
    name,
    description,
    sortOrder,
    createdById: req.user.id,
    createdByName: req.user.name,
  });

  await CompanySetting.updateOne(
    { key: 'GLOBAL' },
    { $set: { policiesInitialized: true } },
    { upsert: true }
  );

  await recordAudit({
    req,
    action: 'POLICY_SECTION_CREATED',
    resourceType: 'PolicySection',
    resourceId: String(section._id),
    details: { name: section.name },
  });

  res.status(201).json({ success: true, data: section });
}

export async function updatePolicySection(req, res) {
  const section = await PolicySection.findById(req.params.id);
  if (!section) throw new NotFoundError('Policy section not found');

  if (req.body.name !== undefined) {
    const cleanName = String(req.body.name).trim();
    if (!cleanName) throw new ValidationError('Section name cannot be empty');
    section.name = cleanName;
  }
  if (req.body.description !== undefined) {
    section.description = String(req.body.description).trim();
  }
  if (req.body.sortOrder !== undefined) {
    section.sortOrder = Number(req.body.sortOrder || 0);
  }
  await section.save();

  await CompanyPolicy.updateMany(
    { sectionId: section._id },
    { $set: { sectionName: section.name } }
  );

  res.json({ success: true, data: section });
}

export async function deletePolicySection(req, res) {
  const section = await PolicySection.findById(req.params.id);
  if (!section) throw new NotFoundError('Policy section not found');

  const attachedPolicies = await CompanyPolicy.find({ sectionId: section._id }).lean();
  if (attachedPolicies.length > 0 && req.query.force !== 'true') {
    throw new ConflictError(
      `Section '${section.name}' contains ${attachedPolicies.length} policy item(s). Delete or move them first, or confirm force delete.`
    );
  }

  for (const pol of attachedPolicies) {
    removeLocalPolicyFile(pol.storageKey);
  }
  await CompanyPolicy.deleteMany({ sectionId: section._id });
  await PolicySection.deleteOne({ _id: section._id });

  await recordAudit({
    req,
    action: 'POLICY_SECTION_DELETED',
    resourceType: 'PolicySection',
    resourceId: String(section._id),
    details: { name: section.name, deletedPolicies: attachedPolicies.length },
  });

  res.json({ success: true, message: `Section '${section.name}' deleted` });
}

export async function addPolicySubsection(req, res) {
  const section = await PolicySection.findById(req.params.sectionId);
  if (!section) throw new NotFoundError('Policy section not found');

  const name = String(req.body.name || '').trim();
  const description = String(req.body.description || '').trim();
  const sortOrder = Number(req.body.sortOrder || (section.subsections?.length || 0) + 1);
  if (!name) throw new ValidationError('Subsection name is required');

  const duplicate = (section.subsections || []).some(
    (s) => s.name.toLowerCase() === name.toLowerCase()
  );
  if (duplicate) {
    throw new ConflictError(`Subsection '${name}' already exists under '${section.name}'`);
  }

  section.subsections.push({ name, description, sortOrder });
  await section.save();

  const createdSub = section.subsections[section.subsections.length - 1];
  await recordAudit({
    req,
    action: 'POLICY_SUBSECTION_CREATED',
    resourceType: 'PolicySection',
    resourceId: String(section._id),
    details: { sectionName: section.name, subsectionName: createdSub.name },
  });

  res.status(201).json({
    success: true,
    data: { section, subsection: createdSub },
  });
}

export async function updatePolicySubsection(req, res) {
  const section = await PolicySection.findById(req.params.sectionId);
  if (!section) throw new NotFoundError('Policy section not found');

  const sub = section.subsections.id(req.params.subId);
  if (!sub) throw new NotFoundError('Policy subsection not found');

  if (req.body.name !== undefined) {
    const clean = String(req.body.name).trim();
    if (!clean) throw new ValidationError('Subsection name cannot be empty');
    sub.name = clean;
  }
  if (req.body.description !== undefined) {
    sub.description = String(req.body.description).trim();
  }
  if (req.body.sortOrder !== undefined) {
    sub.sortOrder = Number(req.body.sortOrder || 0);
  }
  await section.save();

  await CompanyPolicy.updateMany(
    { sectionId: section._id, subsectionId: sub._id },
    { $set: { subsectionName: sub.name } }
  );

  res.json({ success: true, data: { section, subsection: sub } });
}

export async function deletePolicySubsection(req, res) {
  const section = await PolicySection.findById(req.params.sectionId);
  if (!section) throw new NotFoundError('Policy section not found');

  const sub = section.subsections.id(req.params.subId);
  if (!sub) throw new NotFoundError('Policy subsection not found');

  const subName = sub.name;
  sub.deleteOne();
  await section.save();

  // Keep existing policies in the parent section (unlinked from deleted subsection)
  await CompanyPolicy.updateMany(
    { sectionId: section._id, subsectionId: req.params.subId },
    { $set: { subsectionId: null, subsectionName: '' } }
  );

  await recordAudit({
    req,
    action: 'POLICY_SUBSECTION_DELETED',
    resourceType: 'PolicySection',
    resourceId: String(section._id),
    details: { sectionName: section.name, subsectionName: subName },
  });

  res.json({ success: true, message: `Subsection '${subName}' removed` });
}

export async function listPolicies(req, res) {
  await ensureStarterSectionsIfNeverSeeded();
  const filter = {};
  if (!isHrOrManagement(req.user.role)) {
    filter.isPublished = true;
  } else if (req.query.isPublished !== undefined && req.query.isPublished !== '') {
    filter.isPublished = req.query.isPublished === 'true';
  }

  if (req.query.sectionId && mongoose.isValidObjectId(req.query.sectionId)) {
    filter.sectionId = req.query.sectionId;
  }
  if (req.query.subsectionId && mongoose.isValidObjectId(req.query.subsectionId)) {
    filter.subsectionId = req.query.subsectionId;
  }
  if (req.query.search) {
    const rx = new RegExp(
      String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i'
    );
    filter.$or = [
      { title: rx },
      { description: rx },
      { contentText: rx },
      { sectionName: rx },
      { subsectionName: rx },
      { originalName: rx },
    ];
  }

  const policies = await CompanyPolicy.find(filter)
    .sort({ effectiveDate: -1, createdAt: -1 })
    .lean();

  res.json({ success: true, data: policies });
}

async function resolveSectionAndSubsection(sectionId, subsectionId) {
  if (!sectionId || !mongoose.isValidObjectId(sectionId)) {
    throw new ValidationError('Valid policy section is required');
  }
  const section = await PolicySection.findById(sectionId).lean();
  if (!section) throw new NotFoundError('Selected policy section not found');

  let resolvedSubId = null;
  let resolvedSubName = '';
  if (subsectionId && mongoose.isValidObjectId(subsectionId)) {
    const sub = (section.subsections || []).find(
      (s) => String(s._id) === String(subsectionId)
    );
    if (!sub) {
      throw new NotFoundError('Selected subsection does not belong to this section');
    }
    resolvedSubId = sub._id;
    resolvedSubName = sub.name;
  }

  return {
    sectionId: section._id,
    sectionName: section.name,
    subsectionId: resolvedSubId,
    subsectionName: resolvedSubName,
  };
}

export async function uploadPolicy(req, res) {
  const title = String(req.body.title || '').trim();
  const description = String(req.body.description || '').trim();
  const contentText = String(req.body.contentText || '').trim();
  if (!title) throw new ValidationError('Policy title is required');
  if (!req.file && !contentText) {
    throw new ValidationError('Please upload a policy file or provide policy details');
  }

  const { sectionId, sectionName, subsectionId, subsectionName } =
    await resolveSectionAndSubsection(req.body.sectionId, req.body.subsectionId);

  const isPublished = req.body.isPublished !== 'false';
  const storageKey = req.file ? path.join('policies', req.file.filename) : null;

  const policy = await CompanyPolicy.create({
    title,
    description,
    contentText,
    sectionId,
    sectionName,
    subsectionId,
    subsectionName,
    version: String(req.body.version || 'v1.0').trim() || 'v1.0',
    effectiveDate: req.body.effectiveDate ? new Date(req.body.effectiveDate) : new Date(),
    storageKey,
    originalName: req.file ? req.file.originalname : '',
    mimeType: req.file ? req.file.mimetype : '',
    size: req.file ? req.file.size : 0,
    isPublished,
    createdById: req.user.id,
    createdByName: req.user.name,
  });

  await recordAudit({
    req,
    action: 'POLICY_UPLOADED',
    resourceType: 'CompanyPolicy',
    resourceId: String(policy._id),
    details: { title: policy.title, sectionName, subsectionName, isPublished },
  });

  if (isPublished && req.body.notifyEmployees === 'true') {
    await notifyRoles(
      ['super_admin', 'ceo', 'manager', 'hr', 'employee'],
      {
        title: 'New Company Policy Published',
        message: `${policy.sectionName}${policy.subsectionName ? ` → ${policy.subsectionName}` : ''}: ${policy.title} (${policy.version})`,
        type: 'ANNOUNCEMENT',
        relatedRecordId: String(policy._id),
        relatedRoute: '/policies',
      },
      req.user.id
    );
  }

  res.status(201).json({ success: true, data: policy });
}

export async function updatePolicy(req, res) {
  const policy = await CompanyPolicy.findById(req.params.id);
  if (!policy) throw new NotFoundError('Policy not found');

  if (req.body.sectionId !== undefined) {
    const resolved = await resolveSectionAndSubsection(
      req.body.sectionId,
      req.body.subsectionId !== undefined ? req.body.subsectionId : policy.subsectionId
    );
    policy.sectionId = resolved.sectionId;
    policy.sectionName = resolved.sectionName;
    policy.subsectionId = resolved.subsectionId;
    policy.subsectionName = resolved.subsectionName;
  } else if (req.body.subsectionId !== undefined) {
    const resolved = await resolveSectionAndSubsection(policy.sectionId, req.body.subsectionId);
    policy.subsectionId = resolved.subsectionId;
    policy.subsectionName = resolved.subsectionName;
  }

  if (req.body.title !== undefined) {
    const clean = String(req.body.title).trim();
    if (!clean) throw new ValidationError('Policy title cannot be empty');
    policy.title = clean;
  }
  if (req.body.description !== undefined) policy.description = String(req.body.description).trim();
  if (req.body.contentText !== undefined) policy.contentText = String(req.body.contentText).trim();
  if (req.body.version !== undefined) policy.version = String(req.body.version).trim() || 'v1.0';
  if (req.body.effectiveDate !== undefined && req.body.effectiveDate) {
    policy.effectiveDate = new Date(req.body.effectiveDate);
  }
  if (req.body.isPublished !== undefined) {
    policy.isPublished = req.body.isPublished === true || req.body.isPublished === 'true';
  }

  if (req.file) {
    removeLocalPolicyFile(policy.storageKey);
    policy.storageKey = path.join('policies', req.file.filename);
    policy.originalName = req.file.originalname;
    policy.mimeType = req.file.mimetype;
    policy.size = req.file.size;
  }

  policy.updatedById = req.user.id;
  policy.updatedByName = req.user.name;
  await policy.save();

  await recordAudit({
    req,
    action: 'POLICY_UPDATED',
    resourceType: 'CompanyPolicy',
    resourceId: String(policy._id),
    details: { title: policy.title, version: policy.version, isPublished: policy.isPublished },
  });

  res.json({ success: true, data: policy });
}

export async function deletePolicy(req, res) {
  const policy = await CompanyPolicy.findById(req.params.id);
  if (!policy) throw new NotFoundError('Policy not found');

  removeLocalPolicyFile(policy.storageKey);
  await CompanyPolicy.deleteOne({ _id: policy._id });

  await recordAudit({
    req,
    action: 'POLICY_DELETED',
    resourceType: 'CompanyPolicy',
    resourceId: String(policy._id),
    details: { title: policy.title, sectionName: policy.sectionName },
  });

  res.json({ success: true, message: `Policy '${policy.title}' deleted` });
}

export async function downloadPolicyFile(req, res) {
  const policy = await CompanyPolicy.findById(req.params.id).lean();
  if (!policy) throw new NotFoundError('Policy not found');

  if (!isHrOrManagement(req.user.role) && !policy.isPublished) {
    throw new AuthorizationError('This policy is not published to employees');
  }
  if (!policy.storageKey) {
    throw new NotFoundError('No file attached to this policy');
  }

  const fullPath = resolveSafePrivatePath(policy.storageKey);
  if (!fs.existsSync(fullPath)) {
    throw new NotFoundError('Policy file missing on disk');
  }

  const stat = fs.statSync(fullPath);
  const disposition =
    req.query.download === '1' || req.query.download === 'true' ? 'attachment' : 'inline';
  const safeName = (policy.originalName || `${policy.title}.pdf`).replace(/"/g, '');

  res.setHeader('Content-Type', policy.mimeType || 'application/octet-stream');
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
  fs.createReadStream(fullPath).pipe(res);
}

export async function acknowledgePolicy(req, res) {
  const policy = await CompanyPolicy.findById(req.params.id);
  if (!policy) throw new NotFoundError('Policy not found');

  if (!isHrOrManagement(req.user.role) && !policy.isPublished) {
    throw new AuthorizationError('Cannot acknowledge an unpublished policy');
  }

  const empId = req.user.employeeId || req.user.id;
  const already = (policy.acknowledgedBy || []).some((a) => a.employeeId === empId);
  if (!already) {
    policy.acknowledgedBy.push({
      employeeId: empId,
      employeeName: req.user.name || req.user.email,
      acknowledgedAt: new Date(),
    });
    await policy.save();
  }

  res.json({ success: true, data: policy });
}

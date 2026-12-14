import fs from 'fs';
import path from 'path';
import Employee from '../models/Employee.js';
import EmployeeDocument, { DOCUMENT_CATEGORIES } from '../models/EmployeeDocument.js';
import DocumentVersion from '../models/DocumentVersion.js';
import { isHrOrManagement } from '../config/permissions.js';
import { AuthorizationError, NotFoundError, ValidationError } from '../utils/errors.js';
import { resolveSafePrivatePath } from '../middleware/upload.js';
import { recordAudit } from '../services/auditService.js';
import { notifyUserByEmployeeId } from '../services/notificationService.js';

export async function listDocuments(req, res) {
  const isPrivileged = isHrOrManagement(req.user.role);
  const filter = {};
  if (!isPrivileged) {
    filter.employeeId = req.user.employeeId || '__NONE__';
    filter.visibleToEmployee = true;
  } else if (req.query.employeeId) {
    filter.employeeId = req.query.employeeId;
  }
  if (req.query.category) filter.category = req.query.category;
  if (req.query.verificationStatus) filter.verificationStatus = req.query.verificationStatus;

  const docs = await EmployeeDocument.find(filter).sort({ createdAt: -1 }).lean();

  if (!isPrivileged) {
    return res.json({
      success: true,
      data: docs,
      categories: DOCUMENT_CATEGORIES,
    });
  }

  const employees = await Employee.find({
    status: { $ne: 'terminated' },
  })
    .select('employeeId employeeName department departments designation branch status')
    .sort({ department: 1, employeeName: 1 })
    .lean();

  const empMap = new Map();
  const departmentSet = new Set();
  for (const emp of employees) {
    const dept = emp.department || emp.departments?.[0] || 'General';
    departmentSet.add(dept);
    empMap.set(emp.employeeId, {
      employeeId: emp.employeeId,
      employeeName: emp.employeeName,
      department: dept,
      departments: emp.departments?.length ? emp.departments : [dept],
      designation: emp.designation || '',
      branch: emp.branch || '',
      status: emp.status,
    });
  }

  let enrichedDocs = docs.map((d) => {
    const emp = empMap.get(d.employeeId);
    return {
      ...d,
      department: emp?.department || 'General',
      designation: emp?.designation || '',
    };
  });

  if (req.query.department) {
    enrichedDocs = enrichedDocs.filter((d) => d.department === req.query.department);
  }

  if (req.query.search) {
    const q = String(req.query.search).trim().toLowerCase();
    enrichedDocs = enrichedDocs.filter(
      (d) =>
        String(d.employeeName || '').toLowerCase().includes(q) ||
        String(d.employeeId || '').toLowerCase().includes(q) ||
        String(d.title || '').toLowerCase().includes(q) ||
        String(d.category || '').toLowerCase().includes(q) ||
        String(d.department || '').toLowerCase().includes(q)
    );
  }

  res.json({
    success: true,
    data: enrichedDocs,
    categories: DOCUMENT_CATEGORIES,
    employees: Array.from(empMap.values()),
    departments: Array.from(departmentSet).sort((a, b) => a.localeCompare(b)),
  });
}

export async function uploadDocument(req, res) {
  if (!req.file) throw new ValidationError('Document file is required');

  const isPrivileged = isHrOrManagement(req.user.role);
  const targetEmployeeId = isPrivileged && req.body.employeeId ? req.body.employeeId : req.user.employeeId;
  if (!targetEmployeeId) throw new ValidationError('employeeId is required');

  const employee = await Employee.findOne({ employeeId: targetEmployeeId }).lean();
  if (!employee) throw new NotFoundError(`Employee '${targetEmployeeId}' not found`);

  const storageKey = path.join('documents', req.file.filename);
  const doc = await EmployeeDocument.create({
    employeeId: employee.employeeId,
    employeeName: employee.employeeName,
    category: req.body.category || 'Other Documents',
    title: req.body.title || req.file.originalname,
    description: req.body.description || '',
    issueDate: req.body.issueDate ? new Date(req.body.issueDate) : null,
    expiryDate: req.body.expiryDate ? new Date(req.body.expiryDate) : null,
    currentVersion: 1,
    storageKey,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
    size: req.file.size,
    verificationStatus: isPrivileged && req.body.autoVerify === 'true' ? 'VERIFIED' : 'PENDING',
    uploadedById: req.user.id,
    uploadedByName: req.user.name,
    uploadedByRole: req.user.role,
    visibleToEmployee: req.body.visibleToEmployee !== 'false',
  });

  await DocumentVersion.create({
    documentId: doc._id,
    employeeId: employee.employeeId,
    versionNumber: 1,
    storageKey,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
    size: req.file.size,
    uploadedById: req.user.id,
    uploadedByName: req.user.name,
    changeNotes: 'Initial upload',
  });

  await recordAudit({
    req,
    action: 'DOCUMENT_UPLOADED',
    resourceType: 'EmployeeDocument',
    resourceId: doc._id,
    details: { employeeId: employee.employeeId, category: doc.category, title: doc.title },
  });

  if (isPrivileged) {
    await notifyUserByEmployeeId(employee.employeeId, {
      title: 'New Document Added',
      message: `${doc.category}: ${doc.title} was uploaded to your profile.`,
      type: 'DOCUMENT_UPDATE',
      relatedRecordId: String(doc._id),
      relatedRoute: '/documents',
    });
  }

  res.status(201).json({ success: true, data: doc });
}

export async function replaceDocumentVersion(req, res) {
  if (!req.file) throw new ValidationError('Replacement document file is required');
  const doc = await EmployeeDocument.findById(req.params.id);
  if (!doc) throw new NotFoundError('Document not found');

  const nextVersion = (doc.currentVersion || 1) + 1;
  const storageKey = path.join('documents', req.file.filename);

  await DocumentVersion.create({
    documentId: doc._id,
    employeeId: doc.employeeId,
    versionNumber: nextVersion,
    storageKey,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
    size: req.file.size,
    uploadedById: req.user.id,
    uploadedByName: req.user.name,
    changeNotes: req.body.changeNotes || `Replaced with version ${nextVersion}`,
  });

  doc.currentVersion = nextVersion;
  doc.storageKey = storageKey;
  doc.originalName = req.file.originalname;
  doc.mimeType = req.file.mimetype;
  doc.size = req.file.size;
  doc.verificationStatus = 'PENDING';
  await doc.save();

  await recordAudit({
    req,
    action: 'DOCUMENT_REPLACED',
    resourceType: 'EmployeeDocument',
    resourceId: doc._id,
    details: { employeeId: doc.employeeId, version: nextVersion },
  });

  res.json({ success: true, data: doc });
}

export async function verifyDocument(req, res) {
  const doc = await EmployeeDocument.findById(req.params.id);
  if (!doc) throw new NotFoundError('Document not found');

  const { verificationStatus, verificationRemarks = '' } = req.body;
  if (!['VERIFIED', 'REJECTED', 'PENDING'].includes(verificationStatus)) {
    throw new ValidationError('Invalid verificationStatus');
  }

  doc.verificationStatus = verificationStatus;
  doc.verificationRemarks = verificationRemarks;
  doc.verifiedBy = req.user.name;
  doc.verifiedAt = new Date();
  await doc.save();

  await recordAudit({
    req,
    action: `DOCUMENT_${verificationStatus}`,
    resourceType: 'EmployeeDocument',
    resourceId: doc._id,
    details: { employeeId: doc.employeeId, verificationRemarks },
  });

  await notifyUserByEmployeeId(doc.employeeId, {
    title: `Document ${verificationStatus}`,
    message: `${doc.title} (${doc.category}) marked ${verificationStatus.toLowerCase()}.`,
    type: 'DOCUMENT_UPDATE',
    relatedRecordId: String(doc._id),
    relatedRoute: '/documents',
  });

  res.json({ success: true, data: doc });
}

export async function getDocumentVersions(req, res) {
  const doc = await EmployeeDocument.findById(req.params.id).lean();
  if (!doc) throw new NotFoundError('Document not found');
  if (!isHrOrManagement(req.user.role) && (doc.employeeId !== req.user.employeeId || !doc.visibleToEmployee)) {
    throw new AuthorizationError('Not authorized');
  }
  const versions = await DocumentVersion.find({ documentId: doc._id }).sort({ versionNumber: -1 }).lean();
  res.json({ success: true, data: { document: doc, versions } });
}

export async function downloadDocument(req, res) {
  const doc = await EmployeeDocument.findById(req.params.id).lean();
  if (!doc) throw new NotFoundError('Document not found');

  if (!isHrOrManagement(req.user.role)) {
    if (doc.employeeId !== req.user.employeeId || !doc.visibleToEmployee) {
      throw new AuthorizationError('Employees can only download their own permitted documents');
    }
  }

  let target = doc;
  if (req.query.version) {
    const ver = await DocumentVersion.findOne({
      documentId: doc._id,
      versionNumber: Number(req.query.version),
    }).lean();
    if (!ver) throw new NotFoundError('Document version not found');
    target = ver;
  }

  const fullPath = resolveSafePrivatePath(target.storageKey);
  if (!fs.existsSync(fullPath)) throw new NotFoundError('Document file missing on disk');

  await recordAudit({
    req,
    action: 'DOCUMENT_DOWNLOADED',
    resourceType: 'EmployeeDocument',
    resourceId: doc._id,
    details: { employeeId: doc.employeeId, fileName: target.originalName },
  });

  res.download(fullPath, target.originalName);
}

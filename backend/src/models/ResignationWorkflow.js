import mongoose from 'mongoose';

const resignationWorkflowSchema = new mongoose.Schema(
  {
    resignationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Resignation',
      required: true,
      index: true,
    },
    resignationCode: { type: String, required: true, index: true },
    employeeId: { type: String, required: true, index: true },
    fromStage: { type: String, default: null },
    toStage: { type: String, required: true },
    action: { type: String, required: true },
    actorId: { type: String, required: true },
    actorName: { type: String, required: true },
    actorRole: { type: String, required: true },
    remarks: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export default mongoose.model('ResignationWorkflow', resignationWorkflowSchema);

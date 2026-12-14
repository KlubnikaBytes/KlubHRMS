import mongoose from 'mongoose';

const hrTicketCommentSchema = new mongoose.Schema(
  {
    ticketId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'HRTicket',
      required: true,
      index: true,
    },
    ticketNumber: { type: String, required: true, index: true },
    authorId: { type: String, required: true },
    authorName: { type: String, required: true },
    authorRole: { type: String, required: true },
    visibility: { type: String, enum: ['PUBLIC', 'INTERNAL'], default: 'PUBLIC' },
    message: { type: String, required: true, trim: true },
    attachments: {
      type: [
        {
          originalName: String,
          storageKey: String,
          mimeType: String,
          size: Number,
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

export default mongoose.model('HRTicketComment', hrTicketCommentSchema);

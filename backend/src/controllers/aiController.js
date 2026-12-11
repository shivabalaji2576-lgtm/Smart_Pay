const aiService = require('../ai/aiService');
const { ChatbotConversation } = require('../models/SupportAndGovernance');
const { createSchema, fail, ok, checkString } = require('../middleware/validate');
const ApiError = require('../utils/ApiError');

const chatSchema = createSchema((body) => {
  const message = checkString(body.message, { label: 'Message', min: 1, max: 1000, patternMessage: 'Message cannot be empty' });
  if (message.error) return fail('message', 'Message cannot be empty');
  const conversationId = checkString(body.conversationId, { required: false });
  return ok({ message: message.value, conversationId: conversationId.value });
});

async function chat(req, res) {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid chat input', 'VALIDATION_ERROR');
  }
  const result = await aiService.chatWithAssistant({
    user: req.user,
    message: parsed.data.message,
    conversationId: parsed.data.conversationId,
  });
  res.json({ success: true, data: result });
}

async function getFinancialSummary(req, res) {
  const summary = await aiService.buildUserFinancialContext(req.user._id);
  res.json({ success: true, data: { summary } });
}

async function getConversations(req, res) {
  const conversations = await ChatbotConversation.find({ userId: req.user._id })
    .sort({ updatedAt: -1 })
    .limit(15);
  res.json({ success: true, data: { conversations } });
}

module.exports = {
  chat,
  getFinancialSummary,
  getConversations,
};

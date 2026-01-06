# Claude Code & CodeSouler CLI Integration API

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Node.js](https://img.shields.io/badge/node.js-%3E%3D14.0.0-brightgreen.svg)
![Platform](https://img.shields.io/badge/platform-cross--platform-lightgrey.svg)

## 🎯 Overview

A unified API server that integrates Claude Code and CodeSouler CLI tools, providing real-time command execution and streaming responses. Perfect for building chat applications and AI-powered development tools.

## ✨ Key Features

- **🔧 CLI Integration** - Seamlessly execute Claude Code (`ccr`) and CodeSouler commands
- **📡 Real-time Streaming** - Server-Sent Events (SSE) for live CLI output
- **🔄 Message Parsing** - Support for both Claude Code and CodeSouler response formats
- **🌐 REST API** - Standardized API endpoints for easy integration
- **⚡ Asynchronous Processing** - Non-blocking CLI execution with streaming responses

## 🚀 Quick Start

### Prerequisites

- Node.js >= 14.0.0
- npm or yarn
- Claude Code CLI tool installed
- CodeSouler CLI tool installed

### Installation

1. Clone the repository:
```bash
git clone https://github.com/yourusername/parseClaudeOrCodesouler.git
cd parseClaudeOrCodesouler
```

2. Install dependencies:
```bash
npm install
```

3. Configure environment variables:
```bash
cp .env.example .env
# Edit .env with your API keys and configuration
```

4. Start the server:
```bash
npm start
```

The server will start at `http://localhost:3000`

### Testing

Run the test suite to verify CLI integration:
```bash
npm test
```

Or test individual components:
```bash
node test_cli_api.js
node test_frontend_format.js
```

## 📡 API Reference

### Core Endpoint

#### `POST /api/v1/csgbot/codesouler`

Execute CLI commands through the unified API.

**Request Body:**
```javascript
{
  "request_id": "unique-request-id",
  "query": "Your question or command",
  "tool_type": "claude_code", // or "codesouler"
  "tool_config": {
    "codesouler_config": {
      "api_key": "your-api-key",
      "api_base": "https://your-api-base",
      "model": "deepseek-v3.1",
      "mcp_headers": "get_available_tools:token=your-token,..."
    }
  },
  "session_id": "session-identifier"
}
```

**Response:**
- Real-time SSE stream
- JSON-formatted CLI output
- Error handling and status updates

### Additional Endpoints

- `GET /` - Server information and status
- `GET /api/stream` - SSE connection endpoint
- `GET /api/status` - Server health check
- `POST /api/messages` - Alternative message processing
- `POST /api/test` - Testing endpoint

## ⚙️ Configuration

### Environment Variables

Create a `.env` file based on `.env.example`:

```bash
# CodeSouler CLI Configuration
CODESOULER_API_KEY=your-api-key-here
CODESOULER_API_BASE=https://your-api-base-url
CODESOULER_MODEL=deepseek-v3.1
CODESOULER_MCP_HEADERS=get_available_tools:token=your-token-here,...

# Server Configuration
PORT=3000
NODE_ENV=development
```

## 📁 Project Structure

```
parseClaudeOrCodesouler/
├── server.js                    # Main API server
├── test_cli_api.js             # CLI integration tests
├── test_frontend_format.js     # Frontend format compatibility tests
├── send-to-codesouler-api.sh   # Shell integration script
├── package.json                # Project configuration
├── .env.example                # Environment variables template
├── .gitignore                  # Git ignore rules
├── LICENSE                     # MIT license
└── README.md                   # This file
```

## 🛠️ Technical Stack

- **Backend**: Node.js + Express.js
- **Real-time Communication**: Server-Sent Events (SSE)
- **Process Management**: Node.js `child_process` module
- **JSON Streaming**: Real-time JSON parsing and transmission
- **Cross-Origin Support**: CORS middleware

## 🔧 Integration Guide

### Chat Application Integration

1. **User Input** → Chat interface receives user question
2. **API Call** → POST to `/api/v1/csgbot/codesouler`
3. **CLI Execution** → Server executes appropriate CLI tool
4. **Stream Processing** → Real-time JSON parsing of CLI output
5. **Live Updates** → SSE streams responses to frontend
6. **User Experience** → Complete AI-powered conversation

### Example Integration

```javascript
// Frontend SSE connection
const eventSource = new EventSource('/api/stream');
eventSource.onmessage = function(event) {
  const data = JSON.parse(event.data);
  // Handle streaming CLI responses
  console.log(data);
};

// API call
fetch('/api/v1/csgbot/codesouler', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    request_id: 'chat-001',
    query: 'Help me debug this code',
    tool_type: 'claude_code',
    session_id: 'user-session-001'
  })
});
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Commit your changes: `git commit -m 'Add amazing feature'`
4. Push to the branch: `git push origin feature/amazing-feature`
5. Open a Pull Request

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🆘 Support

If you encounter any issues or have questions:

1. Check the [Issues](https://github.com/yourusername/parseClaudeOrCodesouler/issues) page
2. Create a new issue if your problem isn't already reported
3. Provide detailed information about your environment and the issue

## 🔗 Related Projects

- [Claude Code](https://claude.ai/claude-code) - Official Claude CLI tool
- [CodeSouler](https://codesouler.com) - AI-powered development assistant

---

**Made with ❤️ for the AI development community**
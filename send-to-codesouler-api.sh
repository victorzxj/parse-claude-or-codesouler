#!/bin/bash

# CodeSouler API 集成脚本
# 将ccr和codesouler命令的输出发送到统一的/api/v1/csgbot/codesouler API

API_URL="http://localhost:3000/api/v1/csgbot/codesouler"
STATUS_URL="http://localhost:3000/api/status"

# 生成唯一请求ID
generate_request_id() {
    echo "$(date +%s)_$(openssl rand -hex 4)"
}

# 显示使用说明
show_usage() {
    echo "🎯 CodeSouler API 集成工具"
    echo ""
    echo "用法:"
    echo "  $0 ccr [ccr参数...]         # 执行ccr命令并发送到API"
    echo "  $0 codesouler [参数...]      # 执行codesouler命令并发送到API"
    echo "  $0 status                    # 查看服务器状态"
    echo ""
    echo "示例:"
    echo "  # 使用ccr (Claude Code)"
    echo "  $0 ccr code -p --output-format stream-json --verbose \"你好\""
    echo ""
    echo "  # 使用codesouler"
    echo "  $0 codesouler chat --api-key sk-4cvw5v6g3bhw4zzp \\"
    echo "    --api-base https://cloud.infini-ai.com/maas/v1 \\"
    echo "    --model deepseek-v3.1 \\"
    echo "    --mcp-headers \"get_available_tools:token=ff7cdb2e2f8b43c192e674b46c187454,user_uuid=19664487,user_name=victorzxj,user_token=ff7cdb2e2f8b43c192e674b46c187454\" \\"
    echo "    -o stream-json \"你好\""
    echo ""
    echo "  # 查看服务器状态"
    echo "  $0 status"
}

# 检查服务器状态
check_server() {
    if curl -s "$STATUS_URL" > /dev/null 2>&1; then
        return 0
    else
        return 1
    fi
}

# 获取服务器状态
get_server_status() {
    echo "🔍 检查服务器状态..."
    
    response=$(curl -s "$STATUS_URL")
    
    if [ $? -eq 0 ]; then
        echo "🟢 服务器状态: 运行中"
        echo "$response" | jq . 2>/dev/null || echo "$response"
    else
        echo "🔴 服务器状态: 离线"
        echo "💡 请启动服务器: node server.js"
        return 1
    fi
}

# 发送消息到CodeSouler API
send_to_api() {
    local request_id="$1"
    local query="$2"
    local message_type="$3"
    local raw_message="$4"
    local session_id="$5"
    
    # 构建请求体
    local request_body=$(jq -n \
        --arg request_id "$request_id" \
        --arg query "$query" \
        --arg message_type "$message_type" \
        --argjson raw_message "$raw_message" \
        --arg session_id "$session_id" \
        '{
            request_id: $request_id,
            query: $query,
            message_type: $message_type,
            raw_message: $raw_message,
            session_id: $session_id
        }')
    
    echo "📤 发送到API: $request_id"
    
    # 发送请求并处理SSE响应
    curl -s -X POST \
        -H "Content-Type: application/json" \
        -H "Accept: text/event-stream" \
        -d "$request_body" \
        "$API_URL" | while IFS= read -r line; do
        
        if [[ "$line" == data:* ]]; then
            local data="${line#data: }"
            
            if [ "$data" = "[DONE]" ]; then
                echo "✅ API响应完成"
                break
            fi
            
            # 解析响应数据
            local response_type=$(echo "$data" | jq -r '.type // "unknown"' 2>/dev/null)
            local content=$(echo "$data" | jq -r '.content // ""' 2>/dev/null)
            
            case "$response_type" in
                "parsing")
                    echo "🔄 $content"
                    ;;
                "parsed_message")
                    echo "✅ $content"
                    # 显示解析结果
                    local parsed_content=$(echo "$data" | jq -r '.parsedMessage.content // ""' 2>/dev/null)
                    if [ -n "$parsed_content" ]; then
                        echo "📋 解析结果: $parsed_content"
                    fi
                    ;;
                "content")
                    echo "🏁 $content"
                    ;;
                "error")
                    echo "❌ 错误: $content"
                    ;;
                *)
                    echo "📨 $data"
                    ;;
            esac
        fi
    done
}

# 执行ccr命令并发送到API
run_ccr() {
    # 检查ccr是否存在
    if ! command -v ccr &> /dev/null; then
        echo "❌ ccr命令未找到，请确保已安装Claude Code"
        return 1
    fi
    
    local request_id=$(generate_request_id)
    local session_id="ccr_session_$(date +%s)"
    local query="执行ccr命令: $*"
    
    echo "🚀 开始执行ccr命令..."
    echo "📋 命令: ccr $*"
    echo "🆔 请求ID: $request_id"
    echo "🔗 会话ID: $session_id"
    echo ""
    
    # 执行ccr命令并捕获输出
    local temp_file="/tmp/ccr_output_$request_id.jsonl"
    
    # 执行命令并保存输出
    ccr "$@" > "$temp_file" 2>&1
    local exit_code=$?
    
    if [ $exit_code -ne 0 ]; then
        echo "❌ ccr命令执行失败 (退出码: $exit_code)"
        cat "$temp_file"
        rm -f "$temp_file"
        return 1
    fi
    
    # 逐行处理输出
    while IFS= read -r line; do
        # 检查是否为有效JSON
        if echo "$line" | jq . > /dev/null 2>&1; then
            echo "📨 处理消息: $(echo "$line" | jq -r '.type // "unknown"')"
            send_to_api "$request_id" "$query" "claude_code" "$line" "$session_id"
            echo ""
        else
            echo "📄 非JSON输出: $line"
        fi
    done < "$temp_file"
    
    # 清理临时文件
    rm -f "$temp_file"
    
    echo "✅ ccr命令处理完成"
}

# 执行codesouler命令并发送到API
run_codesouler() {
    # 检查codesouler是否存在
    if ! command -v codesouler &> /dev/null; then
        echo "❌ codesouler命令未找到，请确保已安装CodeSouler"
        return 1
    fi
    
    local request_id=$(generate_request_id)
    local session_id="codesouler_session_$(date +%s)"
    local query="执行codesouler命令: $*"
    
    echo "🚀 开始执行codesouler命令..."
    echo "📋 命令: codesouler $*"
    echo "🆔 请求ID: $request_id"
    echo "🔗 会话ID: $session_id"
    echo ""
    
    # 执行codesouler命令并捕获输出
    local temp_file="/tmp/codesouler_output_$request_id.jsonl"
    
    # 执行命令并保存输出
    codesouler "$@" > "$temp_file" 2>&1
    local exit_code=$?
    
    if [ $exit_code -ne 0 ]; then
        echo "❌ codesouler命令执行失败 (退出码: $exit_code)"
        cat "$temp_file"
        rm -f "$temp_file"
        return 1
    fi
    
    # 逐行处理输出
    while IFS= read -r line; do
        # 检查是否为有效JSON
        if echo "$line" | jq . > /dev/null 2>&1; then
            echo "📨 处理消息: $(echo "$line" | jq -r '.type // "unknown"')"
            send_to_api "$request_id" "$query" "codesouler" "$line" "$session_id"
            echo ""
        else
            echo "📄 非JSON输出: $line"
        fi
    done < "$temp_file"
    
    # 清理临时文件
    rm -f "$temp_file"
    
    echo "✅ codesouler命令处理完成"
}

# 清理函数
cleanup() {
    # 清理可能的临时文件
    rm -f /tmp/ccr_output_*.jsonl
    rm -f /tmp/codesouler_output_*.jsonl
}

# 设置清理陷阱
trap cleanup EXIT

# 主逻辑
main() {
    # 检查参数
    if [ $# -eq 0 ]; then
        show_usage
        return 1
    fi
    
    # 检查必要工具
    if ! command -v jq &> /dev/null; then
        echo "❌ jq命令未找到，请安装jq工具"
        echo "💡 安装方法: brew install jq (macOS) 或 apt-get install jq (Ubuntu)"
        return 1
    fi
    
    if ! command -v curl &> /dev/null; then
        echo "❌ curl命令未找到，请安装curl工具"
        return 1
    fi
    
    # 检查服务器状态
    if ! check_server; then
        echo "❌ 无法连接到服务器 ($API_URL)"
        echo "💡 请确保服务器正在运行: node server.js"
        return 1
    fi
    
    case "$1" in
        "ccr")
            shift
            run_ccr "$@"
            ;;
        "codesouler")
            shift
            run_codesouler "$@"
            ;;
        "status")
            get_server_status
            ;;
        "-h"|"--help"|"help")
            show_usage
            ;;
        *)
            echo "❌ 未知命令: $1"
            show_usage
            return 1
            ;;
    esac
}

# 运行主函数
main "$@"
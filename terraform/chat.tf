resource "aws_dynamodb_table" "limits" {
  name         = "marciogh-limits"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"

  attribute {
    name = "pk"
    type = "S"
  }

  ttl {
    attribute_name = "expires"
    enabled        = true
  }
}

resource "random_password" "ip_salt" {
  length = 32
}

data "archive_file" "chat" {
  type        = "zip"
  source_dir  = "${path.module}/../backend/dist/chat"
  output_path = "${path.module}/../backend/dist/chat.zip"
}

resource "aws_cloudwatch_log_group" "chat" {
  name              = "/aws/lambda/marciogh-chat"
  retention_in_days = 14 # the site tells visitors this
}

resource "aws_lambda_function" "chat" {
  function_name                  = "marciogh-chat"
  role                           = "${local.role_arn}/marciogh-chat"
  runtime                        = "nodejs24.x"
  architectures                  = ["arm64"]
  handler                        = "index.handler"
  filename                       = data.archive_file.chat.output_path
  source_code_hash               = data.archive_file.chat.output_base64sha256
  memory_size                    = 512
  timeout                        = 60
  reserved_concurrent_executions = 5

  environment {
    variables = {
      TABLE_NAME        = aws_dynamodb_table.limits.name
      KNOWLEDGE_BASE_ID = aws_bedrockagent_knowledge_base.documents.id
      MODEL_ID          = local.model.id
      INPUT_PRICE       = local.model.input
      OUTPUT_PRICE      = local.model.output
      MONTHLY_CAP_USD   = var.monthly_cap_usd
      LIMIT_IP_HOUR     = var.questions_per_ip_hour
      LIMIT_IP_DAY      = var.questions_per_ip_day
      LIMIT_SITE_DAY    = var.questions_per_day
      MAX_OUTPUT_TOKENS = var.max_output_tokens
      IP_SALT           = random_password.ip_salt.result
      ALLOWED_ORIGINS   = "https://marciogh.com,https://www.marciogh.com"
    }
  }

  depends_on = [aws_cloudwatch_log_group.chat]
}

resource "aws_lambda_function_url" "chat" {
  function_name      = aws_lambda_function.chat.function_name
  authorization_type = "AWS_IAM"
  invoke_mode        = "RESPONSE_STREAM"
}

# Only our CloudFront distribution may call the function URL. AWS needs both.
resource "aws_lambda_permission" "cloudfront_url" {
  statement_id           = "AllowCloudFrontUrl"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = aws_lambda_function.chat.function_name
  function_url_auth_type = "AWS_IAM"
  principal              = "cloudfront.amazonaws.com"
  source_arn             = aws_cloudfront_distribution.site.arn
}

resource "aws_lambda_permission" "cloudfront_invoke" {
  statement_id             = "AllowCloudFrontInvoke"
  action                   = "lambda:InvokeFunction"
  function_name            = aws_lambda_function.chat.function_name
  invoked_via_function_url = true
  principal                = "cloudfront.amazonaws.com"
  source_arn               = aws_cloudfront_distribution.site.arn
}

output "documents_folder" {
  value = "s3://${aws_s3_bucket.knowledge.id}/documents/"
}

output "chat_function_url" {
  description = "Must answer 403 when called directly."
  value       = aws_lambda_function_url.chat.function_url
}

output "knowledge_base_id" {
  value = aws_bedrockagent_knowledge_base.documents.id
}

output "data_source_id" {
  value = aws_bedrockagent_data_source.documents.data_source_id
}
